from unittest.mock import MagicMock

import app.routers.user as user_router
from app.database import get_supabase, get_supabase_admin
from app.main import app


def test_get_current_user(authenticated_client, user_session, user_row, monkeypatch):
    get_user = MagicMock(return_value={**user_row, "authid": "not-public"})
    monkeypatch.setattr(user_router.user_service, "get_user", get_user)

    response = authenticated_client.get("/api/user/me")

    assert response.status_code == 200
    assert response.json() == user_row
    get_user.assert_called_once_with(user_session.db, user_session.user_id)


def test_get_current_user_activity(
    authenticated_client, user_session, monkeypatch
):
    activity = [{
        "cartid": 15,
        "status": "Completed",
        "deadline": "2025-01-04T12:00:00Z",
        "owneruserid": 8,
        "storeid": 4,
        "participant_status": "Inactive",
        "amountcontributed": "25.00",
        "paymentconfirmed": True,
        "joindate": "2025-01-03",
    }]
    get_activity = MagicMock(return_value=activity)
    monkeypatch.setattr(user_router.user_service, "get_user_activity", get_activity)

    response = authenticated_client.get("/api/user/me/activity")

    assert response.status_code == 200
    assert response.json() == activity
    get_activity.assert_called_once_with(user_session.db, user_session.user_id)


def test_get_user(client, fake_db, monkeypatch):
    app.dependency_overrides[get_supabase] = lambda: fake_db
    get_user = MagicMock(return_value={
        "userid": 12,
        "name": "Other User",
        "location": "Boston",
        "authid": "should-not-leak",
    })
    monkeypatch.setattr(user_router.user_service, "get_public_user", get_user)

    response = client.get("/api/user/12")

    assert response.status_code == 200
    assert response.json() == {
        "userid": 12,
        "name": "Other User",
    }
    get_user.assert_called_once_with(fake_db, 12)


def test_get_public_user_activity(client, fake_db, monkeypatch):
    app.dependency_overrides[get_supabase] = lambda: fake_db
    app.dependency_overrides[get_supabase_admin] = lambda: fake_db
    get_activity = MagicMock(return_value={
        "joined": 2, "contribution_count": 3, "average_contribution": 18.50,
        "hosted": 9, "ended": 4, "completed": 2,
    })
    monkeypatch.setattr(user_router.user_service, "get_public_user_activity", get_activity)

    response = client.get("/api/user/12/activity")

    assert response.status_code == 200
    assert response.json() == {
        "joined": 2, "contribution_count": 3, "average_contribution": 18.50,
        "hosted": 9, "ended": 4, "completed": 2,
    }
    get_activity.assert_called_once_with(fake_db, 12, fake_db)


def test_update_current_user_uses_authenticated_session(
    authenticated_client, user_session, monkeypatch
):
    update_user = MagicMock(return_value={
        "userid": 7,
        "name": "New Name",
        "location": "Boston",
    })
    monkeypatch.setattr(user_router.user_service, "update_user", update_user)

    response = authenticated_client.patch(
        "/api/user/me",
        json={"name": "New Name", "location": "Boston"},
    )

    assert response.status_code == 200
    assert response.json()["name"] == "New Name"

    db_arg, user_id_arg, body_arg = update_user.call_args.args
    assert db_arg is user_session.db
    assert user_id_arg == user_session.user_id
    assert body_arg.model_dump(exclude_unset=True) == {
        "name": "New Name",
        "location": "Boston",
    }


def test_update_current_user_rejects_userid(authenticated_client, monkeypatch):
    update_user = MagicMock()
    monkeypatch.setattr(user_router.user_service, "update_user", update_user)

    response = authenticated_client.patch(
        "/api/user/me",
        json={"userid": 12, "name": "Imposter"},
    )

    assert response.status_code == 422
    update_user.assert_not_called()


def test_get_current_user_requires_auth(client):
    response = client.get("/api/user/me")
    assert response.status_code == 401


def test_get_current_user_activity_requires_auth(client):
    response = client.get("/api/user/me/activity")
    assert response.status_code == 401


def test_get_user_requires_positive_id(client, fake_db):
    app.dependency_overrides[get_supabase] = lambda: fake_db

    response = client.get("/api/user/0")

    assert response.status_code == 422
