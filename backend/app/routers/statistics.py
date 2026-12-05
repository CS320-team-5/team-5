from fastapi import APIRouter, Depends, HTTPException, Path
from supabase import Client

from app.database import get_supabase
from app.dependencies.auth import AuthSession, get_auth_session
from app.services import statistics_service

from app.models.statistics import (
    StatisticsUserResponse,
    StatisticsCartResponse,
    StatisticsStoreResponse,
    StatisticsEnterpriseResponse
)


# ==========================================
# ROUTER SETUP
# ==========================================

router = APIRouter(
    prefix="/statistics",
    tags=["Statistics"]
)


# ==========================================
# USER STATISTICS
# ==========================================

@router.get(
    "/users/{user_id}",
    response_model=StatisticsUserResponse
)
def get_user_statistics(
    user_id: int = Path(..., gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    if user_id != session.user_id:
        raise HTTPException(403, "You can only view your own statistics")
    return statistics_service.get_user_statistics(session.db, session.user_id)


# ==========================================
# CART STATISTICS
# ==========================================

@router.get(
    "/carts/{cart_id}/users/{user_id}",
    response_model=StatisticsCartResponse
)
def get_cart_statistics(
    cart_id: int = Path(..., gt=0),
    user_id: int = Path(..., gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    if user_id != session.user_id:
        raise HTTPException(403, "You can only view your own statistics")
    return statistics_service.get_user_cart_statistics(
        db=session.db,
        user_id=session.user_id,
        cart_id=cart_id
    )


# ==========================================
# STORE STATISTICS
# ==========================================

@router.get(
    "/stores/{store_id}",
    response_model=StatisticsStoreResponse
)
def get_store_statistics(
    store_id: int = Path(..., gt=0),
    db: Client = Depends(get_supabase),
):
    return statistics_service.get_store_statistics(db, store_id)


# ==========================================
# ENTERPRISE STATISTICS
# ==========================================

@router.get(
    "/enterprises/{enterprise_name}",
    response_model=StatisticsEnterpriseResponse
)
def get_enterprise_statistics(
    enterprise_name: str,
    db: Client = Depends(get_supabase),
):
    return statistics_service.get_enterprise_statistics(
        db,
        enterprise_name
    )
