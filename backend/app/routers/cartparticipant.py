from fastapi import APIRouter, Depends, Path, Response

from ..dependencies.auth import AuthSession, get_auth_session
from ..models.cartparticipant import (
    CartParticipant,
    CartParticipantWithPayment,
    ParticipantJoin,
    ParticipantUpdate,
)
from ..services import cartparticipant as participant_service

router = APIRouter(
    prefix="/api/cart",
    tags=["Cart Participants"],
)


@router.get(
    "/{cart_id}/participants",
    response_model=list[CartParticipantWithPayment],
)
def get_active_participants(
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return participant_service.get_active_participants(
        cart_id=cart_id,
        session=session,
    )

@router.post(
    "/{cart_id}/participants",
    response_model=CartParticipant,
    status_code=201,
)
def join_cart(
    body: ParticipantJoin,
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return participant_service.join_cart(
        cart_id=cart_id,
        body=body,
        session=session,
    )

@router.patch(
    "/{cart_id}/participants/me",
    response_model=CartParticipantWithPayment,
)
def update_contribution(
    body: ParticipantUpdate,
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return participant_service.update_contribution(
        cart_id=cart_id,
        body=body,
        session=session,
    )


@router.put(
    "/{cart_id}/participants/me/payment",
    response_model=CartParticipantWithPayment,
)
def confirm_payment(
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    return participant_service.confirm_payment(cart_id=cart_id, session=session)


@router.delete(
    "/{cart_id}/participants/me",
    status_code=204,
)
def leave_cart(
    cart_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    participant_service.leave_cart(
        cart_id=cart_id,
        session=session,
    )

    return Response(status_code=204)


@router.delete(
    "/{cart_id}/participants/{participant_user_id}",
    status_code=204,
)
def kick_participant(
    cart_id: int = Path(gt=0),
    participant_user_id: int = Path(gt=0),
    session: AuthSession = Depends(get_auth_session),
):
    participant_service.kick_participant(
        cart_id=cart_id,
        participant_user_id=participant_user_id,
        session=session,
    )

    return Response(status_code=204)
