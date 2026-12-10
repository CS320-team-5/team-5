from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.database import get_supabase
from app.dependencies.auth import AuthSession, get_auth_session
from app.routers import review


@pytest.fixture
def api():
    app = FastAPI()
    app.include_router(review.router)
    public_db = MagicMock()
    app.dependency_overrides[get_supabase] = lambda: public_db
    with TestClient(app) as client:
        yield client, app, public_db


def sign_in(app, db):
    app.dependency_overrides[get_auth_session] = lambda: AuthSession(db, 2, "account", "token")


def test_public_rating_counts(api):
    client, _, db = api
    db.rpc.return_value.execute.return_value.data = [0, 0, 0, 2, 3]
    response = client.get("/api/reviews/7/ratings")
    assert response.status_code == 200
    assert response.json() == [0, 0, 0, 2, 3]
    assert response.headers["Cache-Control"] == "no-store"
    db.rpc.assert_called_once_with("profile_rating_counts", {"p_targetuserid": 7})
    db.table.assert_not_called()


def test_rating_counts_report_unavailable_when_database_function_is_missing(api):
    client, _, db = api
    db.rpc.return_value.execute.side_effect = APIError({"code": "PGRST202", "message": "missing"})
    assert client.get("/api/reviews/7/ratings").status_code == 503


def test_public_reviews_limit_page_and_expose_only_display_fields(api):
    client, _, db = api
    rows = [
        {"reviewid": review_id, "author_name": "Avery Tran", "rating": 4, "commentbody": None}
        for review_id in range(10, 4, -1)
    ]
    db.rpc.return_value.execute.return_value.data = [{**row, "authoruserid": 42} for row in rows]

    response = client.get("/api/reviews/7?page=2")

    assert response.status_code == 200
    assert response.json() == {"reviews": rows[:5], "has_next": True}
    db.rpc.assert_called_once_with("get_public_profile_reviews", {"p_targetuserid": 7, "p_page": 2})
    assert client.get("/api/reviews/7?page=0").status_code == 422


def test_guest_cannot_submit_review(api):
    client, _, db = api
    assert client.post("/api/reviews/7", json={"rating": 5}).status_code == 401
    db.table.assert_not_called()


def test_review_uses_authenticated_client_without_selecting_private_rows(api):
    client, app, public_db = api
    db = MagicMock()
    sign_in(app, db)
    response = client.post("/api/reviews/7", json={"rating": 5, "commentbody": "  Great! "})
    assert response.status_code == 204
    assert not response.content
    public_db.table.assert_not_called()
    db.table.assert_called_once_with("review")
    db.table.return_value.insert.assert_called_once_with({
        "authoruserid": 2,
        "targetuserid": 7,
        "rating": 5,
        "commentbody": "Great!",
    }, returning="minimal")
    db.table.return_value.select.assert_not_called()


@pytest.mark.parametrize("payload", [
    {"rating": 0},
    {"rating": 6},
    {"rating": "5"},
    {"rating": 5, "commentbody": "x" * 301},
    {"rating": 5, "authoruserid": 4},
    {"rating": 5, "targetuserid": 4},
])
def test_reject_invalid_review(api, payload):
    client, app, db = api
    sign_in(app, db)
    assert client.post("/api/reviews/7", json=payload).status_code == 422
    db.table.assert_not_called()


def test_reject_self_review(api):
    client, app, db = api
    sign_in(app, db)
    assert client.post("/api/reviews/2", json={"rating": 5}).status_code == 403
    db.table.assert_not_called()


@pytest.mark.parametrize(("code", "status"), [
    ("42501", 403),
    ("23505", 409),
    ("23503", 404),
    ("XX000", 503),
])
def test_maps_database_errors(api, code, status):
    client, app, db = api
    sign_in(app, db)
    db.table.return_value.insert.return_value.execute.side_effect = APIError({"code": code, "message": "failed"})
    assert client.post("/api/reviews/7", json={"rating": 5}).status_code == status
