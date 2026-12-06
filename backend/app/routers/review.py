from fastapi import APIRouter, Depends, Path, Query, Response
from supabase import Client

from ..dependencies.auth import AuthSession, get_auth_session
from ..database import get_supabase
from ..models.review import ReviewCreate, ReviewResponse, ReviewUpdate
from ..services import review as service

router = APIRouter(prefix="/api/reviews", tags=["Reviews"])


@router.get("", response_model=list[ReviewResponse])
def list_reviews(
    targetuserid: int = Query(gt=0),
    db: Client = Depends(get_supabase),
):
    return service.list_reviews_for_target(db, targetuserid)


@router.post("", response_model=ReviewResponse, status_code=201)
def create_review(
    body: ReviewCreate,
    session: AuthSession = Depends(get_auth_session),
):
    return service.create_review(session.db, body)


@router.patch("/{review_id}", response_model=ReviewResponse)
def update_review(
    body: ReviewUpdate,
    review_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return service.update_review(session.db, review_id, body)


@router.delete("/{review_id}", status_code=204)
def delete_review(
    review_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    service.delete_review(session.db, review_id)
    return Response(status_code=204)
