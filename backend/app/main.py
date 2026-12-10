from fastapi import Depends, FastAPI

from .dependencies.auth import AuthSession, get_auth_session
from .routers.cart import router as cart_router
from .routers.user import router as user_router
from .routers.cartparticipant import router as participant_router
from .routers.message import router as message_router
from .routers.statistics import router as statistic_router
from .routers.store import router as store_router
from .routers.review import router as review_router

app = FastAPI()

app.include_router(cart_router)
app.include_router(user_router)
app.include_router(participant_router)
app.include_router(message_router)
app.include_router(store_router)
app.include_router(statistic_router)
app.include_router(review_router)

@app.get("/")
def read_root():
    return {"message": "CoCart API"}


@app.get("/health")
def health_check():
    return {"status": "healthy"}


@app.get("/auth/test")
def auth_test(
    session: AuthSession = Depends(get_auth_session),
):
    return {
        "authenticated": True,
        "auth_id": session.auth_id,
        "user_id": session.user_id,
    }

    
