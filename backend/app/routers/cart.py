from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Header, Path, Query, Response
from supabase import Client

from ..database import get_supabase, get_supabase_admin
from ..dependencies.auth import AuthSession, get_auth_session
from ..models.cart import Cart, CartCreate, CartStatus, CartUpdate, MyCartItem
from ..models.cart_discovery import CartDiscoveryResponse
from ..services import cart as cart_service
from ..services import cart_discovery as discovery_service


router = APIRouter(prefix="/api/cart", tags=["Cart"])


@router.post("", response_model=Cart, status_code=201)
def create_cart(
    body: CartCreate,
    session: AuthSession = Depends(get_auth_session),
):
    return cart_service.create_cart(body, session)

#gets the previous cart of a user that has a deadline that has passed and returns it in descending order of deadline

@router.get("/history", response_model=list[Cart])
def get_cart_history(
    session: AuthSession = Depends(get_auth_session),
):
    return cart_service.get_cart_history(session)


@router.get("/mine", response_model=list[MyCartItem])
def get_my_carts(
    session: AuthSession = Depends(get_auth_session),
):
    return cart_service.get_my_carts(session)


@router.get("/discover", response_model=CartDiscoveryResponse)
def discover_carts(
    q: str | None = Query(default=None, max_length=200),
    store_type: str | None = Query(default=None, alias="store_type", max_length=30),
    minimum_reached: bool | None = None,
    min_owner_rating: float | None = Query(default=None, ge=0, le=5),
    latitude: float | None = Query(default=None, ge=-90, le=90),
    longitude: float | None = Query(default=None, ge=-180, le=180),
    radius_km: float | None = Query(default=None, gt=0, le=20000),
    sort: Literal["deadline", "newest", "remaining", "distance"] = "deadline",
    authorization: str | None = Header(default=None),
    db: Client = Depends(get_supabase),
    admin_db: Client = Depends(get_supabase_admin),
):
    session = get_auth_session(authorization) if authorization else None
    return discovery_service.discover_carts(
        session.db if session else db,
        admin_db,
        q=q,
        storetype=store_type,
        minimum_reached=minimum_reached,
        min_owner_rating=min_owner_rating,
        latitude=latitude,
        longitude=longitude,
        radius_km=radius_km,
        sort=sort,
        user_id=session.user_id if session else None,
    )


@router.get("/matches", response_model=CartDiscoveryResponse)
def get_cart_matches(
    store_id: int = Query(gt=0, alias="store_id"),
    deadline: datetime = Query(),
    pickup_latitude: float | None = Query(default=None, ge=-90, le=90),
    pickup_longitude: float | None = Query(default=None, ge=-180, le=180),
    session: AuthSession = Depends(get_auth_session),
    admin_db: Client = Depends(get_supabase_admin),
):
    return discovery_service.find_cart_matches(
        session,
        admin_db,
        store_id=store_id,
        proposed_deadline=deadline,
        pickup_latitude=pickup_latitude,
        pickup_longitude=pickup_longitude,
    )

@router.get("/{cart_id}", response_model=Cart)
def get_cart(
    cart_id: int = Path(gt=0),
    db: Client = Depends(get_supabase),
):
    return cart_service.get_cart(db, cart_id)

@router.get("", response_model=list[Cart])
def get_all_carts(
    status: CartStatus | None = None,
    storeid: int | None = None,
    owneruserid: int | None = None,
    location: str | None = None,
    db: Client = Depends(get_supabase),
):
    return cart_service.get_all_carts(
        db=db,
        status=status,
        storeid=storeid,
        owneruserid=owneruserid,
        location=location,
    )

@router.patch("/{cart_id}", response_model=Cart)
def update_cart(
    body: CartUpdate,
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return cart_service.update_cart(
        body=body,
        cart_id=cart_id,
        session=session,
    )


@router.delete("/{cart_id}", status_code=204)
def delete_cart(
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    cart_service.delete_cart(
        cart_id=cart_id,
        session=session,
    )

    return Response(status_code=204)
