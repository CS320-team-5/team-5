from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from postgrest.exceptions import APIError

from app.models.review import ReviewCreate, ReviewUpdate
from app.services import review as service


@pytest.fixture
def db():
    return MagicMock()


@pytest.fixture
def saved_review():
    stamp = datetime(2026, 12, 5, tzinfo=timezone.utc)
    return {"reviewid": 4, "targetuserid": 8, "authoruserid": 7,
            "rating": 5, "commentbody": "Good", "created_at": stamp,
            "updated_at": stamp}


def test_create_review_uses_rpc_and_returns_timestamps(db, saved_review, monkeypatch):
    fake = MagicMock(return_value=saved_review)
    monkeypatch.setattr(service.repository, "create_review", fake)
    result = service.create_review(db, ReviewCreate(targetuserid=8, rating=5, commentbody="Good"))
    assert result.model_dump() == saved_review
    fake.assert_called_once_with(db, 8, 5, "Good")


def test_duplicate_review_maps_to_conflict(db, monkeypatch):
    monkeypatch.setattr(service.repository, "create_review", MagicMock(
        side_effect=APIError({"code": "23505", "message": "duplicate"})
    ))
    with pytest.raises(HTTPException) as error:
        service.create_review(db, ReviewCreate(targetuserid=8, rating=5))
    assert error.value.status_code == 409


def test_create_rejects_database_self_review(db, monkeypatch):
    monkeypatch.setattr(service.repository, "create_review", MagicMock(
        side_effect=APIError({"code": "23514", "message": "self review"})
    ))
    with pytest.raises(HTTPException) as error:
        service.create_review(db, ReviewCreate(targetuserid=7, rating=5))
    assert error.value.status_code == 422


def test_list_reviews_passes_target_filter(db, saved_review, monkeypatch):
    fake = MagicMock(return_value=[saved_review])
    monkeypatch.setattr(service.repository, "list_reviews_for_target", fake)
    assert service.list_reviews_for_target(db, 8)[0].reviewid == 4
    fake.assert_called_once_with(db, 8)


def test_update_uses_only_mutable_fields(db, saved_review, monkeypatch):
    updated = {**saved_review, "rating": 3}
    fake = MagicMock(return_value=updated)
    monkeypatch.setattr(service.repository, "update_review", fake)
    result = service.update_review(db, 4, ReviewUpdate(rating=3))
    assert result.rating == 3
    fake.assert_called_once_with(db, 4, {"rating": 3})


def test_update_empty_body_rejected(db, monkeypatch):
    fake = MagicMock()
    monkeypatch.setattr(service.repository, "update_review", fake)
    with pytest.raises(HTTPException) as error:
        service.update_review(db, 4, ReviewUpdate())
    assert error.value.status_code == 400
    fake.assert_not_called()


def test_update_rls_hidden_row_is_not_found(db, monkeypatch):
    monkeypatch.setattr(service.repository, "update_review", MagicMock(return_value=None))
    with pytest.raises(HTTPException) as error:
        service.update_review(db, 4, ReviewUpdate(rating=2))
    assert error.value.status_code == 404


def test_delete_rls_hidden_row_is_not_found(db, monkeypatch):
    monkeypatch.setattr(service.repository, "delete_review", MagicMock(return_value=False))
    with pytest.raises(HTTPException) as error:
        service.delete_review(db, 4)
    assert error.value.status_code == 404


def test_rls_authorization_error_is_forbidden(db, monkeypatch):
    monkeypatch.setattr(service.repository, "update_review", MagicMock(
        side_effect=APIError({"code": "42501", "message": "permission denied"})
    ))
    with pytest.raises(HTTPException) as error:
        service.update_review(db, 4, ReviewUpdate(rating=2))
    assert error.value.status_code == 403
