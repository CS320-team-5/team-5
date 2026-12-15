
from postgrest.exceptions import APIError
from supabase import Client
from ..models.cart import Cart

def execute_query(query):
    return query.execute().data

def find_cart(db: Client, cart_id: int) -> dict | None:
    rows = execute_query(
        db.table("cart")
        .select("*")
        .eq("cartid", cart_id)
        .limit(1)
    )

    return rows[0] if rows else None

def has_other_participants(db: Client, cart: Cart) -> bool:
    rows = execute_query(
        db.table("cartparticipant")
        .select("userid")
        .eq("cartid", cart.cartid)
        .eq("status", "Active")
        .neq("userid", cart.owneruserid)
        .limit(1)
    )
    return bool(rows)

def has_other_participant_records(db: Client, cart: Cart) -> bool:
    rows = execute_query(
        db.table("cartparticipant")
        .select("userid")
        .eq("cartid", cart.cartid)
        .neq("userid", cart.owneruserid)
        .limit(1)
    )

    return bool(rows)

def insert_cart(db: Client, values: dict):
    return execute_query(
        db.rpc("create_cart_with_owner", {
            "p_storeid": values["storeid"],
            "p_location": values.get("location"),
            "p_deadline": values["deadline"],
            "p_minimumamount": values["minimumamount"],
            "p_owner_amount": values["owneramount"],
            "p_notes": values.get("notes"),
            "p_pickup_latitude": values.get("pickup_latitude"),
            "p_pickup_longitude": values.get("pickup_longitude"),
            "p_title": values.get("title"),
            "p_max_participant_count": values.get(
                "max_participant_count", 2
            ),
        })
    )

def get_cart_history(db: Client, user_id: int, now: str):
    return execute_query(
        db.table("cart")
        .select("*")
        .eq("owneruserid", user_id)
        .lte("deadline", now)
        .order("deadline", desc=True)
    )

def get_all_carts(
    db: Client,
    status: str | None,
    storeid: int | None,
    owneruserid: int | None,
    location: str | None,
    now: str,
):
    query = db.table("cart").select("*").order("cartid")

    if status is not None:
        query = query.eq("status", status)

    if storeid is not None:
        query = query.eq("storeid", storeid)

    if owneruserid is not None:
        query = query.eq("owneruserid", owneruserid)

    if location is not None:
        query = query.eq("location", location)

    if status == "Active":
        query = query.gt("deadline", now)

    return execute_query(query)

def update_cart(
    db: Client,
    cart_id: int,
    user_id: int,
    changes: dict,
):
    params = {
        "p_cartid": cart_id,
        "p_storeid": changes.get("storeid"),
        "p_location": changes.get("location"),
        "p_deadline": changes.get("deadline"),
        "p_minimumamount": changes.get("minimumamount"),
        "p_notes": changes.get("notes"),
        "p_status": changes.get("status"),
        "p_change_storeid": "storeid" in changes,
        "p_change_location": "location" in changes,
        "p_change_deadline": "deadline" in changes,
        "p_change_minimumamount": "minimumamount" in changes,
        "p_change_notes": "notes" in changes,
        "p_pickup_latitude": changes.get("pickup_latitude"),
        "p_pickup_longitude": changes.get("pickup_longitude"),
        "p_change_pickup_latitude": "pickup_latitude" in changes,
        "p_change_pickup_longitude": "pickup_longitude" in changes,
    }
    return execute_query(
        db.rpc("update_cart_with_rules", params)
    )

def update_cart_title(db: Client, cart_id: int, title: str):
    return execute_query(
        db.rpc("update_cart_title", {
            "p_cartid": cart_id,
            "p_title": title,
        })
    )

def update_cart_minimum(db: Client, cart_id: int, minimumamount: str):
    return execute_query(
        db.rpc("update_cart_minimum", {
            "p_cartid": cart_id,
            "p_minimumamount": minimumamount,
        })
    )

def update_cart_capacity(db: Client, cart_id: int, max_participant_count: int):
    return execute_query(
        db.rpc("update_cart_capacity", {
            "p_cartid": cart_id,
            "p_max_participant_count": max_participant_count,
        })
    )

def transfer_cart_ownership(
    db: Client,
    cart_id: int,
    new_owner_userid: int,
):
    return execute_query(
        db.rpc("transfer_cart_ownership", {
            "p_cartid": cart_id,
            "p_new_owner_userid": new_owner_userid,
        })
    )

def delete_cart(
    db: Client,
    cart_id: int,
) -> bool:
    data = db.rpc("delete_or_cancel_cart", {"p_cartid": cart_id}).execute().data
    if isinstance(data, bool):
        return data
    return bool(data and data[0] is True)
