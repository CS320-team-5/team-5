
from fastapi import HTTPException
from httpx import RequestError
from postgrest.exceptions import APIError
from supabase import Client

from ..dependencies.auth import AuthSession
from ..repositories import review_repository as repo
from ..models.review import ProfileReviewCreate, PublicReviewPage, ReviewCreate, ReviewUpdate


def get_rating_counts(db: Client, target_user_id: int) -> list[int]:
    try:
        return repo.get_rating_counts(db, target_user_id)
    except (APIError, RequestError) as error:
        raise HTTPException(503, "Could not load ratings.") from error


def get_public_reviews(db: Client, target_user_id: int, page: int) -> PublicReviewPage:
    try:
        rows = repo.get_public_reviews(db, target_user_id, page)
    except (APIError, RequestError) as error:
        raise HTTPException(503, "Could not load community reviews.") from error
    page_size = 5
    return PublicReviewPage(reviews=rows[:page_size], has_next=len(rows) > page_size)


def submit_profile_review(session: AuthSession, target_user_id: int, review: ProfileReviewCreate) -> None:
    if session.user_id == target_user_id:
        raise HTTPException(403, "You cannot review your own profile.")

    try:
        repo.insert_profile_review(session.db, {
            "authoruserid": session.user_id,
            "targetuserid": target_user_id,
            "rating": review.rating,
            "commentbody": review.commentbody or None,
        })
    except APIError as error:
        if error.code == "42501":
            raise HTTPException(403, "Review submission is blocked by the database's review permissions.") from error
        if error.code == "23505":
            raise HTTPException(409, "The database rejected the review because of a uniqueness rule.") from error
        if error.code == "23503":
            raise HTTPException(404, "Profile not found.") from error
        raise HTTPException(503, "Could not submit your review.") from error
    except RequestError as error:
        raise HTTPException(503, "Could not submit your review.") from error


def create_review(db: Client, review: ReviewCreate):
    data = review.model_dump(exclude={"timeStamp"})
    result = repo.create_review(db, data)
    return result[0]


def get_reviews(db: Client):
    return repo.get_reviews(db)


def get_review(db: Client, review_id: int):
    result = repo.get_review(db, review_id)

    if not result:
        raise HTTPException(
            status_code=404,
            detail="Review not found"
        )

    return result[0]


def update_review(
    db: Client,
    review_id: int,
    review: ReviewUpdate
):
    data = review.model_dump(exclude_unset=True)

    if not data:
        raise HTTPException(
            status_code=400,
            detail="No fields provided"
        )

    get_review(db, review_id)

    result = repo.update_review(db, review_id, data)

    if not result:
        raise HTTPException(
            status_code=404,
            detail="Review not found"
        )

    return result[0]


def delete_review(db: Client, review_id: int):
    get_review(db, review_id)

    result = repo.delete_review(db, review_id)

    if not result:
        raise HTTPException(
            status_code=404,
            detail="Review not found"
        )
