from datetime import date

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


def get_user_activity(db: Client, user_id: int) -> list[dict]:
    participant_rows = (
        db.table("cartparticipant")
        .select(
            "cartid,status,amountcontributed,paymentconfirmed,joindate"
        )
        .eq("userid", user_id)
        .execute()
        .data
    )
    owned_carts = (
        db.table("cart")
        .select("cartid,status,deadline,owneruserid,storeid")
        .eq("owneruserid", user_id)
        .execute()
        .data
    )
    participant_cart_ids = {
        row["cartid"] for row in participant_rows
    } - {cart["cartid"] for cart in owned_carts}
    joined_carts = (
        db.table("cart")
        .select("cartid,status,deadline,owneruserid,storeid")
        .in_("cartid", sorted(participant_cart_ids))
        .execute()
        .data
        if participant_cart_ids
        else []
    )

    carts_by_id = {
        cart["cartid"]: cart
        for cart in [*owned_carts, *joined_carts]
    }
    participants_by_cart_id = {
        row["cartid"]: row for row in participant_rows
    }
    return [
        {
            **cart,
            "participant_status": participant.get("status"),
            "amountcontributed": participant.get("amountcontributed"),
            "paymentconfirmed": participant.get("paymentconfirmed"),
            "joindate": _finite_join_date(participant.get("joindate")),
        }
        for cart_id, cart in sorted(carts_by_id.items())
        for participant in [participants_by_cart_id.get(cart_id, {})]
    ]


def _finite_join_date(value: str | date | None) -> str | date | None:
    """Reject non-finite or malformed dates that cannot form chart buckets."""
    if value is None or isinstance(value, date):
        return value
    if value.lower() in {"infinity", "-infinity"}:
        return None
    try:
        date.fromisoformat(value)
    except ValueError:
        return None
    return value
