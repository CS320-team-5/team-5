from supabase import Client

REVIEW_FIELDS = (
    "reviewid,targetuserid,authoruserid,rating,commentbody,created_at,updated_at"
)


def create_review(db: Client, target_user_id: int, rating: int,
                  comment_body: str | None) -> dict | None:
    result = db.rpc(
        "batch2a_create_review",
        {
            "p_targetuserid": target_user_id,
            "p_rating": rating,
            "p_commentbody": comment_body,
        },
    ).execute()
    data = result.data
    if isinstance(data, list):
        return data[0] if data else None
    return data


def list_reviews_for_target(db: Client, target_user_id: int) -> list[dict]:
    return (
        db.table("review")
        .select(REVIEW_FIELDS)
        .eq("targetuserid", target_user_id)
        .order("created_at", desc=True)
        .order("reviewid", desc=True)
        .execute()
        .data
    )


def update_review(db: Client, review_id: int, changes: dict) -> dict | None:
    rows = (
        db.table("review")
        .update(changes)
        .eq("reviewid", review_id)
        .select(REVIEW_FIELDS)
        .execute()
        .data
    )
    return rows[0] if rows else None


def delete_review(db: Client, review_id: int) -> bool:
    rows = (
        db.table("review")
        .delete()
        .eq("reviewid", review_id)
        .select("reviewid")
        .execute()
        .data
    )
    return bool(rows)
