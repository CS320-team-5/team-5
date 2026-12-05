from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database import get_supabase
from app.dependencies.auth import AuthSession, get_auth_session
from app.routers import statistics as statistics_router


@pytest.fixture
def client(monkeypatch):
    service = statistics_router.statistics_service
    handlers = {
        "get_user_statistics": lambda db, uid: {
            "user_id": uid,
            "total_contributions": 60.0,
            "average_contribution": 30.0,
            "average_rating": 4.0,
        },
        "get_user_cart_statistics": lambda db, user_id, cart_id: {
            "user_id": user_id,
            "cart_id": cart_id,
            "total_contribution": 20.0,
        },
        "get_store_statistics": lambda db, sid: {
            "store_id": sid,
            "total_open_carts": 2,
            "total_contributions": 140.0,
        },
        "get_enterprise_statistics": lambda db, name: {
            "enterprise_name": name,
            "total_locations": 3,
        },
    }
    mocks = {}
    for name, action in handlers.items():
        mocked = Mock(side_effect=action)
        monkeypatch.setattr(service, name, mocked)
        mocks[name] = mocked

    app = FastAPI()
    app.include_router(statistics_router.router)
    db = object()
    session = AuthSession(
        db=db,
        user_id=7,
        auth_id="test-auth-uuid",
        access_token="test-token",
    )
    app.dependency_overrides[get_supabase] = lambda: db
    app.dependency_overrides[get_auth_session] = lambda: session
    return TestClient(app), mocks, db


def test_user_endpoint_is_personal_and_uses_session_db(client):
    http, mocks, db = client
    response = http.get("/statistics/users/7")
    assert response.status_code == 200
    assert response.json()["total_contributions"] == 60.0
    mocks["get_user_statistics"].assert_called_once_with(db, 7)


def test_user_endpoint_rejects_other_users(client):
    http, mocks, _ = client
    response = http.get("/statistics/users/1")
    assert response.status_code == 403
    mocks["get_user_statistics"].assert_not_called()


def test_cart_endpoint_is_personal_and_uses_session_db(client):
    http, mocks, db = client
    response = http.get("/statistics/carts/10/users/7")
    assert response.status_code == 200
    assert response.json()["total_contribution"] == 20.0
    mocks["get_user_cart_statistics"].assert_called_once_with(
        db=db, user_id=7, cart_id=10
    )


def test_cart_endpoint_rejects_other_users(client):
    http, mocks, _ = client
    response = http.get("/statistics/carts/10/users/1")
    assert response.status_code == 403
    mocks["get_user_cart_statistics"].assert_not_called()


def test_personal_endpoints_require_authentication(client):
    http, _, _ = client
    app = http.app
    app.dependency_overrides.pop(get_auth_session)
    assert http.get("/statistics/users/7").status_code == 401
    assert http.get("/statistics/carts/10/users/7").status_code == 401


def test_store_endpoint_remains_public_aggregate(client):
    http, mocks, db = client
    http.app.dependency_overrides.pop(get_auth_session)
    response = http.get("/statistics/stores/8")
    assert response.status_code == 200
    assert response.json()["total_open_carts"] == 2
    assert response.json()["total_contributions"] == 140.0
    mocks["get_store_statistics"].assert_called_once_with(db, 8)


def test_enterprise_endpoint_remains_public_aggregate(client):
    http, mocks, db = client
    http.app.dependency_overrides.pop(get_auth_session)
    response = http.get("/statistics/enterprises/Example")
    assert response.status_code == 200
    assert response.json()["total_locations"] == 3
    mocks["get_enterprise_statistics"].assert_called_once_with(db, "Example")


@pytest.mark.parametrize(
    "url",
    [
        "/statistics/users/0",
        "/statistics/users/not-an-int",
        "/statistics/carts/-2/users/7",
        "/statistics/carts/10/users/0",
        "/statistics/stores/0",
    ],
)
def test_invalid_path_returns_422(client, url):
    http, _, _ = client
    assert http.get(url).status_code == 422
