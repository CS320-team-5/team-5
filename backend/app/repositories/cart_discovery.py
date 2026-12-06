from supabase import Client


def _rows(query):
    return query.execute().data or []


def list_public_active_carts(db: Client, now: str, limit: int = 200) -> list[dict]:
    return _rows(
        db.table("cart")
        .select(
            "cartid,storeid,owneruserid,location,pickup_latitude,"
            "pickup_longitude,deadline,status,minimumamount,currentamount,notes,created_at"
        )
        .eq("status", "Active")
        .gt("deadline", now)
        .order("deadline")
        .limit(limit)
    )


def list_public_stores(db: Client, store_ids: list[int]) -> list[dict]:
    if not store_ids:
        return []
    return _rows(
        db.table("store")
        .select("storeid,enterprisename,storetype,address")
        .in_("storeid", store_ids)
    )


def list_public_reviews(db: Client, target_user_ids: list[int]) -> list[dict]:
    if not target_user_ids:
        return []
    return _rows(
        db.table("review")
        .select("targetuserid,rating")
        .in_("targetuserid", target_user_ids)
    )


def get_public_user_name(db: Client, user_id: int) -> str:
    response = db.rpc("get_public_user_profile", {"p_userid": user_id}).execute()
    rows = response.data or []
    return rows[0].get("name") or "CoCart member" if rows else "CoCart member"


def count_active_participants(admin_db: Client, cart_ids: list[int]) -> dict[int, int]:
    """Read only cart id/status for already-public cart IDs; return aggregates only."""
    if not cart_ids:
        return {}
    rows = _rows(
        admin_db.table("cartparticipant")
        .select("cartid")
        .in_("cartid", cart_ids)
        .eq("status", "Active")
    )
    counts: dict[int, int] = {}
    for row in rows:
        cart_id = row.get("cartid")
        if cart_id is not None:
            counts[cart_id] = counts.get(cart_id, 0) + 1
    return counts


def list_user_participations(db: Client, user_id: int) -> list[dict]:
    return _rows(
        db.table("cartparticipant")
        .select("cartid,status")
        .eq("userid", user_id)
    )

