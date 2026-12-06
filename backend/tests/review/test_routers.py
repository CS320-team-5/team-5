from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.database import get_supabase
from app.dependencies.auth import AuthSession, get_auth_session
from app.routers import review as review_router


@pytest.fixture
def saved_review():
    stamp = datetime(2026, 12, 5, tzinfo=timezone.utc)
    return {"reviewid": 4, "targetuserid": 8, "authoruserid": 7,
            "rating": 5, "commentbody": "Good", "created_at": stamp,
            "updated_at": stamp}


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(review_router.router)
    db = MagicMock()
    session = AuthSession(db=db, user_id=7, auth_id="auth-7", access_token="token")
    app.dependency_overrides[get_supabase] = lambda: db
    app.dependency_overrides[get_auth_session] = lambda: session
    with TestClient(app) as test_client:
        yield test_client


def test_public_list_requires_target_and_returns_scoped_reviews(client, saved_review, monkeypatch):
    fake = MagicMock(return_value=[saved_review])
    monkeypatch.setattr(review_router.service, "list_reviews_for_target", fake)
    response = client.get("/api/reviews?targetuserid=8")
    assert response.status_code == 200
    assert response.json()[0]["authoruserid"] == 7
    assert response.json()[0]["created_at"] == "2026-12-05T00:00:00Z"
    fake.assert_called_once_with(client.app.dependency_overrides[get_supabase](), 8)


@pytest.mark.parametrize("url", ["/api/reviews", "/api/reviews?targetuserid=0"])
def test_public_list_requires_positive_target(client, url):
    assert client.get(url).status_code == 422


def test_create_requires_auth(client, saved_review, monkeypatch):
    client.app.dependency_overrides.pop(get_auth_session)
    fake = MagicMock()
    monkeypatch.setattr(review_router.service, "create_review", fake)
    response = client.post("/api/reviews", json={"targetuserid": 8, "rating": 5})
    assert response.status_code == 401
    fake.assert_not_called()


def test_create_ignores_no_identity_from_client_and_calls_session_service(client, saved_review, monkeypatch):
    fake = MagicMock(return_value=saved_review)
    monkeypatch.setattr(review_router.service, "create_review", fake)
    response = client.post("/api/reviews", json={
        "targetuserid": 8, "rating": 5, "commentbody": "Good",
    })
    assert response.status_code == 201
    assert response.json()["reviewid"] == 4
    session = client.app.dependency_overrides[get_auth_session]()
    fake.assert_called_once_with(session.db, review_router.ReviewCreate(
        targetuserid=8, rating=5, commentbody="Good"
    ))


def test_create_rejects_client_author_and_timestamps(client):
    response = client.post("/api/reviews", json={
        "targetuserid": 8, "rating": 5, "authoruserid": 1,
        "created_at": "2026-01-01T00:00:00Z",
    })
    assert response.status_code == 422


def test_patch_only_accepts_rating_and_comment(client, saved_review, monkeypatch):
    fake = MagicMock(return_value=saved_review)
    monkeypatch.setattr(review_router.service, "update_review", fake)
    response = client.patch("/api/reviews/4", json={"rating": 3})
    assert response.status_code == 200
    assert fake.call_args.args[1:] == (4, review_router.ReviewUpdate(rating=3))
    assert client.patch("/api/reviews/4", json={"authoruserid": 10}).status_code == 422


def test_patch_empty_returns_clear_client_error(client, monkeypatch):
    monkeypatch.setattr(review_router.service, "update_review", MagicMock(
        side_effect=HTTPException(400, "No fields provided")
    ))
    response = client.patch("/api/reviews/4", json={})
    assert response.status_code == 400


def test_delete_requires_auth_and_returns_empty_success(client, monkeypatch):
    fake = MagicMock()
    monkeypatch.setattr(review_router.service, "delete_review", fake)
    response = client.delete("/api/reviews/4")
    assert response.status_code == 204
    assert response.content == b""
    fake.assert_called_once()


def test_patch_delete_invalid_ids(client):
    assert client.patch("/api/reviews/0", json={"rating": 4}).status_code == 422
    assert client.delete("/api/reviews/0").status_code == 422
