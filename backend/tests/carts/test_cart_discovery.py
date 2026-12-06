from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database import get_supabase, get_supabase_admin
from app.dependencies.auth import AuthSession, get_auth_session
from app.models.cart_discovery import CartDiscoveryItem
from app.routers import cart as cart_router
from app.services import cart_discovery as service


def _cart(cartid, *, owner=10, store=4, deadline="2030-06-01T12:00:00+00:00",
          lat=42.37, lon=-72.52, current="10.00"):
    return {
        "cartid": cartid, "storeid": store, "owneruserid": owner,
        "location": "Campus center", "pickup_latitude": lat,
        "pickup_longitude": lon, "deadline": deadline, "status": "Active",
        "minimumamount": "30.00", "currentamount": current,
        "created_at": f"2026-01-{cartid:02d}T12:00:00+00:00",
        "notes": "Bring reusable bags",
    }


def _install_assembly_mocks(monkeypatch, participation=None):
    monkeypatch.setattr(service.repository, "list_public_stores", lambda *_: [{
        "storeid": 4, "enterprisename": "Market", "storetype": "groceries",
        "address": "1 Main St",
    }])
    monkeypatch.setattr(service.repository, "list_public_reviews", lambda *_: [
        {"targetuserid": 10, "rating": 5}, {"targetuserid": 10, "rating": 3},
    ])
    # This mocked aggregate intentionally contains no participant identity or amount.
    monkeypatch.setattr(service.repository, "count_active_participants", lambda *_: {1: 3, 2: 2})
    monkeypatch.setattr(service.repository, "list_user_participations", lambda *_: participation or [])
    monkeypatch.setattr(service.repository, "get_public_user_name", lambda *_: "Cart owner")


def test_discovery_returns_only_public_cart_data_and_aggregates(monkeypatch):
    monkeypatch.setattr(service.repository, "list_public_active_carts", lambda *_: [
        _cart(1), _cart(2, deadline="2030-06-02T12:00:00+00:00", current="30.00"),
    ])
    _install_assembly_mocks(monkeypatch)

    result = service.discover_carts(object(), object(), latitude=42.37,
                                    longitude=-72.52, sort="distance")

    assert result.total == 2
    first = result.items[0]
    assert isinstance(first, CartDiscoveryItem)
    assert first.participant_count == 3
    assert first.owner_average_rating == 4
    assert first.owner_review_count == 2
    assert first.remaining_minimum == 20
    assert first.distance_km == 0
    assert "userid" not in first.model_dump()
    assert "amountcontributed" not in first.model_dump()
    public_shape = first.model_dump(mode="json", by_alias=True)
    assert public_shape["store_type"] == "groceries"
    assert public_shape["pickup_location"] == "Campus center"
    assert public_shape["remaining_amount"] == "20.00"


def test_discovery_search_type_minimum_and_radius_filters(monkeypatch):
    monkeypatch.setattr(service.repository, "list_public_active_carts", lambda *_: [
        _cart(1), _cart(2, store=5, lat=43.0, lon=-72.52),
    ])
    monkeypatch.setattr(service.repository, "list_public_stores", lambda _db, ids: [
        {"storeid": sid, "enterprisename": "Market" if sid == 4 else "Other",
         "storetype": "groceries", "address": "1 Main St"} for sid in ids
    ])
    monkeypatch.setattr(service.repository, "list_public_reviews", lambda *_: [])
    monkeypatch.setattr(service.repository, "count_active_participants", lambda *_: {})
    monkeypatch.setattr(service.repository, "list_user_participations", lambda *_: [])
    monkeypatch.setattr(service.repository, "get_public_user_name", lambda *_: "Owner")

    result = service.discover_carts(
        object(), object(), q="  MARKET ", storetype="groceries",
        minimum_reached=False, latitude=42.37, longitude=-72.52, radius_km=10,
    )
    assert [item.cartid for item in result.items] == [1]


def test_discovery_searches_notes_filters_owner_rating_and_sorts_by_created_at(monkeypatch):
    monkeypatch.setattr(service.repository, "list_public_active_carts", lambda *_: [
        _cart(1),
        {**_cart(2), "created_at": "2026-02-01T12:00:00+00:00"},
    ])
    _install_assembly_mocks(monkeypatch)

    result = service.discover_carts(
        object(), object(), q="reusable bags", min_owner_rating=4, sort="newest"
    )

    assert [item.cartid for item in result.items] == [2, 1]
    assert result.items[0].notes == "Bring reusable bags"


def test_discovery_rejects_unpaired_coordinates():
    from fastapi import HTTPException
    import pytest

    with pytest.raises(HTTPException) as error:
        service.discover_carts(object(), object(), latitude=42.0)
    assert error.value.status_code == 422


def test_discovery_requires_location_for_distance_sort_or_radius():
    import pytest
    from fastapi import HTTPException

    for options in ({"sort": "distance"}, {"radius_km": 5}):
        with pytest.raises(HTTPException) as error:
            service.discover_carts(object(), object(), **options)
        assert error.value.status_code == 422


def test_matching_excludes_owner_and_active_member_but_allows_rejoin(monkeypatch):
    carts = [
        _cart(1, owner=10),
        _cart(2, owner=11, deadline="2030-06-01T13:00:00+00:00"),
        _cart(3, owner=12),
        _cart(4, owner=13, store=5),
    ]
    monkeypatch.setattr(service.repository, "list_public_active_carts", lambda *_: carts)
    _install_assembly_mocks(monkeypatch, [
        {"cartid": 2, "status": "Active"},
        {"cartid": 3, "status": "Inactive"},
    ])
    session = SimpleNamespace(db=object(), user_id=10)

    result = service.find_cart_matches(
        session, object(), store_id=4,
        proposed_deadline=datetime(2030, 6, 1, 12, tzinfo=timezone.utc),
        pickup_latitude=42.37, pickup_longitude=-72.52,
    )

    assert [item.cartid for item in result.items] == [3]
    assert result.items[0].can_rejoin is True
    assert "You joined this cart before" in result.items[0].match_reasons


def test_matching_rejects_naive_deadline():
    from fastapi import HTTPException
    import pytest

    with pytest.raises(HTTPException) as error:
        service.find_cart_matches(
            SimpleNamespace(db=object(), user_id=1), object(), store_id=4,
            proposed_deadline=datetime(2030, 6, 1),
        )
    assert error.value.status_code == 422


def test_routes_publish_discovery_and_protect_matches(monkeypatch):
    app = FastAPI()
    app.include_router(cart_router.router)
    db, admin_db = object(), object()
    session = AuthSession(db=db, user_id=7, auth_id="auth-7", access_token="token")
    app.dependency_overrides[get_supabase] = lambda: db
    app.dependency_overrides[get_supabase_admin] = lambda: admin_db
    app.dependency_overrides[get_auth_session] = lambda: session
    discover = Mock(return_value={"items": [], "total": 0})
    matches = Mock(return_value={"items": [], "total": 0})
    monkeypatch.setattr(cart_router.discovery_service, "discover_carts", discover)
    monkeypatch.setattr(cart_router.discovery_service, "find_cart_matches", matches)

    with TestClient(app) as http:
        response = http.get("/api/cart/discover?sort=deadline&minimum_reached=false")
        assert response.status_code == 200 and response.json() == {"items": [], "total": 0}
        discover.assert_called_once_with(
            db, admin_db, q=None, storetype=None, minimum_reached=False,
            min_owner_rating=None, latitude=None, longitude=None, radius_km=None,
            sort="deadline", user_id=None,
        )
        monkeypatch.setattr(cart_router, "get_auth_session", lambda _: session)
        response = http.get("/api/cart/discover?store_type=groceries", headers={
            "Authorization": "Bearer demo-token",
        })
        assert response.status_code == 200
        discover.assert_called_with(
            db, admin_db, q=None, storetype="groceries", minimum_reached=None,
            min_owner_rating=None, latitude=None, longitude=None, radius_km=None,
            sort="deadline", user_id=7,
        )
        response = http.get(
            "/api/cart/matches?store_id=4&deadline=2030-06-01T12:00:00Z"
        )
        assert response.status_code == 200
        matches.assert_called_once_with(
            session, admin_db, store_id=4,
            proposed_deadline=datetime(2030, 6, 1, 12, tzinfo=timezone.utc),
            pickup_latitude=None, pickup_longitude=None,
        )

    app.dependency_overrides.pop(get_auth_session)
    with TestClient(app) as http:
        assert http.get("/api/cart/matches?store_id=4&deadline=2030-06-01T12:00:00Z").status_code == 401
