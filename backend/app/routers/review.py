from fastapi import APIRouter, Depends, Path, Query, Response
from supabase import Client

from ..database import get_supabase
from ..dependencies.auth import AuthSession, get_auth_session
from ..models.review import ProfileReviewCreate, PublicReviewPage
from ..services import review as service


router = APIRouter(prefix="/api/reviews", tags=["Reviews"])


@router.get("/{user_id}/ratings", response_model=list[int])
def get_rating_counts(
    response: Response,
    user_id: int = Path(gt=0),
    db: Client = Depends(get_supabase),
):
    response.headers["Cache-Control"] = "no-store"
    return service.get_rating_counts(db, user_id)


@router.post("/{user_id}", status_code=204)
def submit_profile_review(
    review: ProfileReviewCreate,
    user_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    service.submit_profile_review(session, user_id, review)


@router.get("/{user_id}", response_model=PublicReviewPage)
def get_public_reviews(
    response: Response,
    user_id: int = Path(gt=0),
    page: int = Query(default=1, ge=1, le=2147483647),
    db: Client = Depends(get_supabase),
):
    response.headers["Cache-Control"] = "no-store"
    return service.get_public_reviews(db, user_id, page)
