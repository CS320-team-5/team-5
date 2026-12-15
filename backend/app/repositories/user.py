from supabase import Client


PUBLIC_USER_COLUMNS = "userid,name,location"


def get_user(db: Client, user_id: int) -> dict | None:
    """Fetch a user's public profile fields from Supabase."""

    rows = (
        db.table("users")
        .select(f"{PUBLIC_USER_COLUMNS},deleted_at")
        .eq("userid", user_id)
        .limit(1)
        .execute()
        .data
    )
    return rows[0] if rows else None


def update_user(db: Client, user_id: int, changes: dict) -> dict | None:
    """Update one user's permitted fields and return the public profile."""

    rows = (
        db.table("users")
        .update(changes)
        .eq("userid", user_id)
        .select(PUBLIC_USER_COLUMNS)
        .execute()
        .data
    )
    return rows[0] if rows else None

def get_public_user(db: Client, user_id: int) -> dict | None:
    rows = db.rpc(
        "get_public_user_profile", {"p_userid": user_id}
    ).execute().data
    return rows[0] if rows else None


def get_public_user_activity(db: Client, user_id: int) -> dict | None:
    rows = db.rpc("get_public_user_activity", {"p_userid": user_id}).execute().data
    return rows[0] if rows else None


def get_public_completed_cart_count(db: Client, user_id: int) -> int:
    """Count distinct completed carts associated with a public profile."""
    participant_carts = (
        db.table("cartparticipant")
        .select("cartid")
        .eq("userid", user_id)
        .execute()
        .data
    )
    owned_carts = (
        db.table("cart")
        .select("cartid")
        .eq("owneruserid", user_id)
        .execute()
        .data
    )
    cart_ids = {row["cartid"] for row in participant_carts}
    cart_ids.update(row["cartid"] for row in owned_carts)
    if not cart_ids:
        return 0
    completed = (
        db.table("cart")
        .select("cartid")
        .in_("cartid", sorted(cart_ids))
        .eq("status", "Completed")
        .execute()
        .data
    )
    return len({row["cartid"] for row in completed})


def get_my_cart_activity(db: Client, user_id: int) -> list[dict]:
    """Return owned carts and this user's own participation history only."""
    participants = (
        db.table("cartparticipant")
        .select(
            "cartid,status,amountcontributed,paymentconfirmed,joindate"
        )
        .eq("userid", user_id)
        .execute()
        .data
    )
    owned_ids = (
        db.table("cart")
        .select("cartid")
        .eq("owneruserid", user_id)
        .execute()
        .data
    )
    cart_ids = {row["cartid"] for row in participants}
    cart_ids.update(row["cartid"] for row in owned_ids)
    if not cart_ids:
        return []

    carts = (
        db.table("cart")
        .select("cartid,status,deadline,owneruserid,storeid")
        .in_("cartid", sorted(cart_ids))
        .execute()
        .data
    )
    cart_by_id = {row["cartid"]: row for row in carts}
    activity = []
    participant_cart_ids = set()
    for participant in participants:
        cart = cart_by_id.get(participant["cartid"])
        if cart is None:
            continue
        participant_cart_ids.add(participant["cartid"])
        join_date = participant["joindate"]
        if isinstance(join_date, str) and join_date.lower() in {"infinity", "-infinity"}:
            join_date = None
        activity.append({
            **cart,
            "participant_status": participant["status"],
            "amountcontributed": participant["amountcontributed"],
            "paymentconfirmed": participant["paymentconfirmed"],
            "joindate": join_date,
        })

    for cart_id in sorted(set(cart_by_id) - participant_cart_ids):
        cart = cart_by_id[cart_id]
        if cart["owneruserid"] == user_id:
            activity.append({
                **cart,
                "participant_status": None,
                "amountcontributed": None,
                "paymentconfirmed": None,
                "joindate": None,
            })

    return sorted(activity, key=lambda row: row["cartid"])
