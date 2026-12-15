from typing import NoReturn

from fastapi import HTTPException
from httpx import RequestError
from postgrest.exceptions import APIError
from supabase import Client

from ..dependencies.auth import AuthSession
from ..models.user import (
    PublicUserActivity,
    UserCartActivity,
    UserProfile,
    UserPublic,
    UserUpdate,
)
from ..repositories import user as user_repository


def _raise_database_error(error: APIError | RequestError) -> NoReturn:
    """Translate known Supabase failures into API error responses."""

    if isinstance(error, RequestError):
        raise HTTPException(
            status_code=503,
            detail="Could not reach Supabase",
        ) from error

    if error.code == "23505":
        raise HTTPException(
            status_code=409,
            detail="A user with this unique value already exists",
        ) from error

    if error.code in {"42501", "PGRST301", "PGRST302"}:
        raise HTTPException(
            status_code=403,
            detail="Database access denied",
        ) from error

    if error.code in {"23502", "23514", "22003"}:
        raise HTTPException(
            status_code=422,
            detail="Database constraint failed",
        ) from error

    raise HTTPException(
        status_code=503,
        detail="Supabase could not complete the request",
    ) from error


def get_user(db: Client, user_id: int) -> UserProfile:
    """Read the authenticated user's own profile, including private location."""

    try:
        row = user_repository.get_user(db, user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    if row is None:
        raise HTTPException(status_code=404, detail="User not found")
    if row.get("deleted_at") is not None:
        return UserProfile(
            userid=row["userid"],
            name="Deleted User",
            location=None,
    )
    return UserProfile.model_validate(row)

def update_user(
    db: Client,
    user_id: int,
    body: UserUpdate,
) -> UserProfile:
    """Update permitted fields for the user ID supplied by the router."""

    changes = body.model_dump(exclude_unset=True)

    if not changes:
        return get_user(db, user_id)

    try:
        row = user_repository.update_user(db, user_id, changes)
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    if row is None:
        raise HTTPException(status_code=404, detail="User not found")

    return UserProfile.model_validate(row)

def get_public_user(db: Client, user_id: int) -> UserPublic:
    try:
        row = user_repository.get_public_user(db, user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    if row is None:
        raise HTTPException(status_code=404, detail="User not found")

    return UserPublic.model_validate(row)


def get_public_user_activity(
    db: Client, user_id: int, completed_activity_db: Client | None = None
) -> PublicUserActivity:
    try:
        row = user_repository.get_public_user_activity(db, user_id)
        completed = user_repository.get_public_completed_cart_count(
            completed_activity_db or db, user_id
        )
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    if row is None:
        raise HTTPException(status_code=404, detail="User activity not found")
    row["completed"] = completed
    return PublicUserActivity.model_validate(row)


def get_my_cart_activity(session: AuthSession) -> list[UserCartActivity]:
    try:
        rows = user_repository.get_my_cart_activity(session.db, session.user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)
    return [UserCartActivity.model_validate(row) for row in rows]
