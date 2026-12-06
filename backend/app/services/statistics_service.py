from datetime import datetime, timezone

import numpy as np
import pandas as pd
from fastapi import HTTPException
from httpx import RequestError
from postgrest.exceptions import APIError
from supabase import Client

from app.models.statistics import (
    StatisticsCartResponse,
    StatisticsEnterpriseResponse,
    StatisticsStoreResponse,
    StatisticsUserResponse,
)
from app.repositories import statistics_repository as repository


def union(df1: pd.DataFrame, df2: pd.DataFrame) -> pd.DataFrame:
    return (
        pd.concat([df1, df2], ignore_index=True)
        .drop_duplicates()
        .reset_index(drop=True)
    )


def join(
    df1: pd.DataFrame,
    df2: pd.DataFrame,
    on: str,
    how: str = "inner",
) -> pd.DataFrame:
    return pd.merge(df1, df2, on=on, how=how)


def error_handler(error: Exception):
    if isinstance(error, HTTPException):
        raise error
    if isinstance(error, APIError):
        raise HTTPException(
            status_code=500,
            detail="Database error while fetching statistics.",
        ) from error
    if isinstance(error, RequestError):
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to the database.",
        ) from error
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=str(error)) from error
    raise HTTPException(
        status_code=500,
        detail="An unexpected error occurred.",
    ) from error


def to_dataframe(response) -> pd.DataFrame:
    return pd.DataFrame(response.data)


def avg_rating_of_a_user(db: Client, user_id: int) -> float | None:
    try:
        reviews = to_dataframe(
            repository.get_review_table(db, target_user_id=user_id)
        )
        if reviews.empty or "rating" not in reviews:
            return None
        ratings = reviews["rating"].dropna()
        if ratings.empty:
            return None
        return float(np.mean(ratings.to_numpy(dtype=float)))
    except Exception as error:
        error_handler(error)


def total_contribution_by_user_in_cart(
    db: Client,
    user_id: int,
    cart_id: int,
) -> float:
    try:
        participants = to_dataframe(
            repository.get_cart_participants_table(
                db, cart_id=cart_id, user_id=user_id
            )
        )
        if participants.empty:
            return 0.0
        return float(participants["amountcontributed"].sum())
    except Exception as error:
        error_handler(error)


def average_contribution_by_user(db: Client, user_id: int) -> float | None:
    try:
        participants = to_dataframe(
            repository.get_cart_participants_table(db, user_id=user_id)
        )
        if participants.empty:
            return None
        contributions = participants["amountcontributed"].dropna()
        if contributions.empty:
            return None
        return float(contributions.mean())
    except Exception as error:
        error_handler(error)


def total_contributions_by_user(db: Client, user_id: int) -> float:
    try:
        participants = to_dataframe(
            repository.get_cart_participants_table(db, user_id=user_id)
        )
        if participants.empty:
            return 0.0
        return float(participants["amountcontributed"].fillna(0).sum())
    except Exception as error:
        error_handler(error)


def total_number_of_locations_per_enterprise(
    db: Client,
    enterprise_name: str,
) -> int:
    try:
        stores = to_dataframe(
            repository.get_stores_table(db, enterprise_name=enterprise_name)
        )
        return int(stores["storeid"].nunique()) if not stores.empty else 0
    except Exception as error:
        error_handler(error)


def _public_open_carts_at_store(db: Client, store_id: int):
    now = datetime.now(timezone.utc).isoformat()
    return repository.get_carts_table(
        db,
        store_id=store_id,
        status="Active",
        deadline_after=now,
    )


def total_open_carts_by_store(db: Client, store_id: int) -> int:
    try:
        carts = to_dataframe(_public_open_carts_at_store(db, store_id))
        return int(carts["cartid"].nunique()) if not carts.empty else 0
    except Exception as error:
        error_handler(error)


def total_contributions_at_store(db: Client, store_id: int) -> float:
    """Sum current intended contributions for publicly visible open carts."""
    try:
        carts = to_dataframe(_public_open_carts_at_store(db, store_id))
        if carts.empty:
            return 0.0
        return float(carts["currentamount"].fillna(0).sum())
    except Exception as error:
        error_handler(error)


def get_user_statistics(db: Client, user_id: int) -> StatisticsUserResponse:
    try:
        participation_count, completed_count = repository.get_user_participation_summary(
            db, user_id
        )
        review_rows = to_dataframe(
            repository.get_review_table(db, target_user_id=user_id)
        )
        review_count = int(review_rows["reviewid"].nunique()) if not review_rows.empty else 0
    except Exception as error:
        error_handler(error)

    return StatisticsUserResponse(
        user_id=user_id,
        total_contributions=total_contributions_by_user(db, user_id),
        average_contribution=average_contribution_by_user(db, user_id),
        average_rating=avg_rating_of_a_user(db, user_id),
        reviews_received=review_count,
        carts_participated=participation_count,
        completed_carts=completed_count,
    )


def get_user_cart_statistics(
    db: Client,
    user_id: int,
    cart_id: int,
) -> StatisticsCartResponse:
    return StatisticsCartResponse(
        cart_id=cart_id,
        user_id=user_id,
        total_contribution=total_contribution_by_user_in_cart(
            db, user_id, cart_id
        ),
    )


def get_store_statistics(db: Client, store_id: int) -> StatisticsStoreResponse:
    return StatisticsStoreResponse(
        store_id=store_id,
        total_open_carts=total_open_carts_by_store(db, store_id),
        total_contributions=total_contributions_at_store(db, store_id),
    )


def get_enterprise_statistics(
    db: Client,
    enterprise_name: str,
) -> StatisticsEnterpriseResponse:
    return StatisticsEnterpriseResponse(
        enterprise_name=enterprise_name,
        total_locations=total_number_of_locations_per_enterprise(
            db, enterprise_name
        ),
    )
