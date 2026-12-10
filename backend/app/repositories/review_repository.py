
from supabase import Client

TABLE = "review"


def get_rating_counts(db: Client, target_user_id: int) -> list[int]:
    return db.rpc("profile_rating_counts", {"p_targetuserid": target_user_id}).execute().data


def get_public_reviews(db: Client, target_user_id: int, page: int) -> list[dict]:
    return db.rpc("get_public_profile_reviews", {
        "p_targetuserid": target_user_id,
        "p_page": page,
    }).execute().data


def insert_profile_review(db: Client, data: dict) -> None:
    db.table(TABLE).insert(data, returning="minimal").execute()


def create_review(db: Client, data: dict):
    return (
        db.table(TABLE)
        .insert(data)
        .execute()
        .data
    )


def get_reviews(db: Client):
    return (
        db.table(TABLE)
        .select("*")
        .execute()
        .data
    )


def get_review(db: Client, review_id: int):
    return (
        db.table(TABLE)
        .select("*")
        .eq("reviewid", review_id)
        .execute()
        .data
    )


def update_review(db: Client, review_id: int, data: dict):
    return (
        db.table(TABLE)
        .update(data)
        .eq("reviewid", review_id)
        .execute()
        .data
    )


def delete_review(db: Client, review_id: int):
    return (
        db.table(TABLE)
        .delete()
        .eq("reviewid", review_id)
        .execute()
        .data
    )
