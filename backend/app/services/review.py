from typing import NoReturn

from fastapi import HTTPException
from httpx import RequestError
from postgrest.exceptions import APIError
from supabase import Client

from ..models.review import ReviewCreate, ReviewResponse, ReviewUpdate
from ..repositories import review_repository as repository


def _raise_database_error(error: APIError | RequestError) -> NoReturn:
    if isinstance(error, RequestError):
        raise HTTPException(503, "Could not reach Supabase") from error
    if error.code == "23505":
        raise HTTPException(409, "You have already reviewed this user") from error
    if error.code == "23503":
        raise HTTPException(404, "Target user not found") from error
    if error.code in {"42501", "PGRST301", "PGRST302"}:
        raise HTTPException(403, "Database access denied") from error
    if error.code in {"23502", "23514", "22001", "22003"}:
        raise HTTPException(422, "Review violates a database constraint") from error
    raise HTTPException(503, "Supabase could not complete the request") from error


def create_review(db: Client, review: ReviewCreate) -> ReviewResponse:
    try:
        row = repository.create_review(
            db, review.targetuserid, review.rating, review.commentbody
        )
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    if row is None:
        raise HTTPException(403, "Review creation was not permitted")
    return ReviewResponse.model_validate(row)


def list_reviews_for_target(db: Client, target_user_id: int) -> list[ReviewResponse]:
    try:
        rows = repository.list_reviews_for_target(db, target_user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    return [ReviewResponse.model_validate(row) for row in rows]


def update_review(db: Client, review_id: int, review: ReviewUpdate) -> ReviewResponse:
    changes = review.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(400, "No fields provided")
    try:
        row = repository.update_review(db, review_id, changes)
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    if row is None:
        # RLS deliberately makes another author's review indistinguishable from missing.
        raise HTTPException(404, "Review not found")
    return ReviewResponse.model_validate(row)


def delete_review(db: Client, review_id: int) -> None:
    try:
        deleted = repository.delete_review(db, review_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    if not deleted:
        raise HTTPException(404, "Review not found")
