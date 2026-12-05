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
    query = db.table("cartparticipant").select("*")
    if cart_id is not None:
        query = query.eq("cartid", cart_id)
    if user_id is not None:
        query = query.eq("userid", user_id)
    if status is not None:
        query = query.eq("status", status)
    return query.execute()


def get_review_table(
    db: Client,
    review_id: int | None = None,
    target_user_id: int | None = None,
):
    query = db.table("review").select("*")
    if review_id is not None:
        query = query.eq("reviewid", review_id)
    if target_user_id is not None:
        query = query.eq("targetuserid", target_user_id)
    return query.execute()
