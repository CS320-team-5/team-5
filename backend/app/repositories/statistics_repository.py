from datetime import datetime

from supabase import Client


def get_users_table(db: Client, user_id: int | None = None):
    query = db.table("users").select("*")
    if user_id is not None:
        query = query.eq("userid", user_id)
    return query.execute()


def get_carts_table(
    db: Client,
    cart_id: int | None = None,
    store_id: int | None = None,
    status: str | None = None,
    deadline_after: datetime | str | None = None,
):
    query = db.table("cart").select("*")
    if cart_id is not None:
        query = query.eq("cartid", cart_id)
    if store_id is not None:
        query = query.eq("storeid", store_id)
    if status is not None:
        query = query.eq("status", status)
    if deadline_after is not None:
        query = query.gt("deadline", deadline_after)
    return query.execute()


def get_stores_table(
    db: Client,
    store_id: int | None = None,
    enterprise_name: str | None = None,
):
    query = db.table("store").select("*")
    if store_id is not None:
        query = query.eq("storeid", store_id)
    if enterprise_name is not None:
        query = query.eq("enterprisename", enterprise_name)
    return query.execute()


def get_cart_participants_table(
    db: Client,
    cart_id: int | None = None,
    user_id: int | None = None,
    status: str | None = None,
):
    query = db.table("cartparticipant").select(
        "cartid,userid,status,amountcontributed"
    )
    if cart_id is not None:
        query = query.eq("cartid", cart_id)
    if user_id is not None:
        query = query.eq("userid", user_id)
    if status is not None:
        query = query.eq("status", status)
    return query.execute()


def get_user_participation_summary(db: Client, user_id: int) -> tuple[int, int]:
    """Count the user's own participation rows and visible completed carts."""
    participant_rows = (
        db.table("cartparticipant")
        .select("cartid")
        .eq("userid", user_id)
        .execute()
        .data
        or []
    )
    cart_ids = list({row["cartid"] for row in participant_rows if row.get("cartid") is not None})
    if not cart_ids:
        return 0, 0
    cart_rows = (
        db.table("cart")
        .select("cartid,status")
        .in_("cartid", cart_ids)
        .execute()
        .data
        or []
    )
    completed_ids = {row["cartid"] for row in cart_rows if row.get("status") == "Completed"}
    # A participation record is unique per user/cart by the database primary key.
    return len(cart_ids), len(completed_ids)


def get_review_table(
    db: Client,
    review_id: int | None = None,
    target_user_id: int | None = None,
):
    query = db.table("review").select("reviewid,targetuserid,rating")
    if review_id is not None:
        query = query.eq("reviewid", review_id)
    if target_user_id is not None:
        query = query.eq("targetuserid", target_user_id)
    return query.execute()
