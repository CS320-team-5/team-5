from datetime import datetime, timezone
from decimal import Decimal
from math import asin, cos, radians, sin, sqrt

from fastapi import HTTPException
from httpx import RequestError
from postgrest.exceptions import APIError
from supabase import Client

from ..dependencies.auth import AuthSession
from ..models.cart_discovery import CartDiscoveryItem, CartDiscoveryResponse
from ..repositories import cart_discovery as repository
from .cart import _raise_database_error


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance used only to rank/filter nearby pickup points."""
    lat1, lon1, lat2, lon2 = map(radians, (lat1, lon1, lat2, lon2))
    dlat, dlon = lat2 - lat1, lon2 - lon1
    hav = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
    return 6371.0 * 2 * asin(sqrt(min(1.0, max(0.0, hav))))


def _ratings(rows: list[dict]) -> dict[int, tuple[float | None, int]]:
    grouped: dict[int, list[float]] = {}
    for row in rows:
        grouped.setdefault(row["targetuserid"], []).append(float(row["rating"]))
    return {
        user_id: (sum(values) / len(values), len(values))
        for user_id, values in grouped.items()
    }


def _assemble(
    db: Client,
    admin_db: Client,
    carts: list[dict],
    user_id: int | None = None,
) -> list[CartDiscoveryItem]:
    if not carts:
        return []
    try:
        stores = repository.list_public_stores(db, list({c["storeid"] for c in carts}))
        ratings = _ratings(repository.list_public_reviews(
            db, list({c["owneruserid"] for c in carts})
        ))
        counts = repository.count_active_participants(
            admin_db, [c["cartid"] for c in carts]
        )
        participations = (
            repository.list_user_participations(db, user_id)
            if user_id is not None else []
        )
        names = {
            owner_id: repository.get_public_user_name(db, owner_id)
            for owner_id in {c["owneruserid"] for c in carts}
        }
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    stores_by_id = {row["storeid"]: row for row in stores}
    my_status_by_cart = {row["cartid"]: row["status"] for row in participations}
    result = []
    for cart in carts:
        store = stores_by_id.get(cart["storeid"])
        if not store:
            continue
        average, review_count = ratings.get(cart["owneruserid"], (None, 0))
        amount = Decimal(str(cart["currentamount"]))
        minimum = Decimal(str(cart["minimumamount"]))
        participation_status = my_status_by_cart.get(cart["cartid"])
        membership = (
            "owner" if cart["owneruserid"] == user_id
            else "active" if participation_status == "Active"
            else "inactive" if participation_status == "Inactive"
            else None
        )
        result.append(CartDiscoveryItem(
            cartid=cart["cartid"], storeid=cart["storeid"],
            store_name=store["enterprisename"], store_address=store.get("address"),
            storetype=store["storetype"], owneruserid=cart["owneruserid"],
            owner_name=names.get(cart["owneruserid"], "CoCart member"),
            owner_average_rating=average, owner_review_count=review_count,
            participant_count=counts.get(cart["cartid"], 0),
            location=cart.get("location"),
            notes=cart.get("notes"),
            pickup_location=cart.get("location"),
            pickup_latitude=cart.get("pickup_latitude"),
            pickup_longitude=cart.get("pickup_longitude"),
            deadline=cart["deadline"], status="Active", minimumamount=minimum,
            created_at=cart.get("created_at"),
            currentamount=amount, remaining_minimum=max(minimum - amount, 0),
            can_rejoin=participation_status == "Inactive",
            membership=membership,
        ))
    return result


def discover_carts(
    db: Client,
    admin_db: Client,
    *,
    q: str | None = None,
    storetype: str | None = None,
    minimum_reached: bool | None = None,
    min_owner_rating: float | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    radius_km: float | None = None,
    sort: str = "deadline",
    user_id: int | None = None,
) -> CartDiscoveryResponse:
    if (latitude is None) != (longitude is None):
        raise HTTPException(422, "Latitude and longitude must be supplied together")
    if radius_km is not None and latitude is None:
        raise HTTPException(422, "A search location is required when radius_km is set")
    if sort == "distance" and latitude is None:
        raise HTTPException(422, "A search location is required to sort by distance")
    now = datetime.now(timezone.utc)
    try:
        carts = repository.list_public_active_carts(db, now.isoformat())
        items = _assemble(db, admin_db, carts, user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    query = (q or "").strip().casefold()
    filtered = []
    for item in items:
        if storetype and item.storetype.casefold() != storetype.casefold():
            continue
        if minimum_reached is not None and (item.remaining_minimum == 0) != minimum_reached:
            continue
        if min_owner_rating is not None and (
            item.owner_average_rating is None
            or item.owner_average_rating < min_owner_rating
        ):
            continue
        searchable = " ".join(filter(None, (
            item.store_name, item.store_address, item.owner_name, item.location, item.notes
        ))).casefold()
        if query and query not in searchable:
            continue
        if latitude is not None:
            if item.pickup_latitude is None or item.pickup_longitude is None:
                if radius_km is not None:
                    continue
            else:
                item.distance_km = distance_km(
                    latitude, longitude, float(item.pickup_latitude),
                    float(item.pickup_longitude),
                )
                if radius_km is not None and item.distance_km > radius_km:
                    continue
        filtered.append(item)

    sorters = {
        "deadline": lambda item: item.deadline,
        "newest": lambda item: item.created_at or datetime.min.replace(tzinfo=timezone.utc),
        "remaining": lambda item: (item.remaining_minimum, item.deadline),
        "distance": lambda item: (
            item.distance_km is None,
            item.distance_km if item.distance_km is not None else float("inf"),
        ),
    }
    if sort not in sorters:
        raise HTTPException(422, "Sort must be deadline, newest, remaining, or distance")
    filtered.sort(key=sorters[sort], reverse=(sort == "newest"))
    return CartDiscoveryResponse(items=filtered, total=len(filtered))


def find_cart_matches(
    session: AuthSession,
    admin_db: Client,
    *,
    store_id: int,
    proposed_deadline: datetime,
    pickup_latitude: float | None = None,
    pickup_longitude: float | None = None,
) -> CartDiscoveryResponse:
    if (pickup_latitude is None) != (pickup_longitude is None):
        raise HTTPException(422, "Pickup latitude and longitude must be supplied together")
    if proposed_deadline.tzinfo is None or proposed_deadline.utcoffset() is None:
        raise HTTPException(422, "Deadline must include a timezone")
    now = datetime.now(timezone.utc)
    try:
        carts = repository.list_public_active_carts(session.db, now.isoformat())
        carts = [cart for cart in carts if cart["storeid"] == store_id]
        participations = repository.list_user_participations(session.db, session.user_id)
        statuses = {row["cartid"]: row["status"] for row in participations}
        carts = [
            cart for cart in carts
            if cart["owneruserid"] != session.user_id
            and statuses.get(cart["cartid"]) != "Active"
            and abs(datetime.fromisoformat(cart["deadline"].replace("Z", "+00:00"))
                    - proposed_deadline).total_seconds() <= 12 * 60 * 60
        ]
        items = _assemble(session.db, admin_db, carts, session.user_id)
    except (APIError, RequestError) as error:
        _raise_database_error(error)

    matched = []
    for item in items:
        reasons = ["Same store branch", "Deadline within 12 hours"]
        if pickup_latitude is not None and item.pickup_latitude is not None:
            item.distance_km = distance_km(
                pickup_latitude, pickup_longitude,
                float(item.pickup_latitude), float(item.pickup_longitude),
            )
            if item.distance_km > 25:
                continue
            reasons.append(f"Pickup is {item.distance_km:.1f} km away")
        elif pickup_latitude is not None:
            reasons.append("Pickup distance unavailable")
        if item.can_rejoin:
            reasons.append("You joined this cart before")
        item.match_reasons = reasons
        matched.append(item)

    matched.sort(key=lambda item: (
        item.distance_km is None,
        item.distance_km if item.distance_km is not None else 0,
        abs((item.deadline - proposed_deadline).total_seconds()),
        item.deadline,
    ))
    return CartDiscoveryResponse(items=matched, total=len(matched))

