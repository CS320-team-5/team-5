from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from app.models.review import ReviewCreate, ReviewResponse, ReviewUpdate


def test_create_model_accepts_contract_fields_only():
    body = ReviewCreate(targetuserid=2, rating=5, commentbody="Nice")
    assert body.model_dump() == {"targetuserid": 2, "rating": 5, "commentbody": "Nice"}


@pytest.mark.parametrize("payload", [
    {"targetuserid": 0, "rating": 5},
    {"targetuserid": 2, "rating": 0},
    {"targetuserid": 2, "rating": 6},
    {"targetuserid": 2, "rating": 5, "authoruserid": 7},
    {"targetuserid": 2, "rating": 5, "created_at": "2026-01-01"},
    {"targetuserid": 2, "rating": 5, "commentbody": "x" * 301},
])
def test_create_rejects_invalid_or_untrusted_fields(payload):
    with pytest.raises(ValidationError):
        ReviewCreate(**payload)


def test_update_accepts_only_mutable_fields_and_null_comment():
    assert ReviewUpdate(commentbody=None).model_dump(exclude_unset=True) == {"commentbody": None}
    with pytest.raises(ValidationError):
        ReviewUpdate(authoruserid=9)


def test_response_includes_timestamps_and_expected_public_fields():
    response = ReviewResponse(
        reviewid=1, targetuserid=2, authoruserid=3, rating=4, commentbody=None,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        updated_at=datetime(2026, 1, 2, tzinfo=timezone.utc),
    )
    assert set(response.model_dump()) == {
        "reviewid", "targetuserid", "authoruserid", "rating", "commentbody", "created_at", "updated_at"
    }
