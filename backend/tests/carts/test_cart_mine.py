from unittest.mock import MagicMock

from app.routers import cart as cart_router


def test_get_mine_route_returns_owned_and_historical_participation(
    authenticated_client, user_session, monkeypatch
):
    result = [{
        "cart": {
            "cartid": 3,
            "storeid": 1,
            "owneruserid": 8,
            "deadline": "2026-10-01T18:00:00Z",
            "minimumamount": "20.00",
            "currentamount": "0.00",
            "status": "Completed",
        },
        "relationship": "participant",
        "my_participation": {
            "cartid": 3,
            "userid": user_session.user_id,
            "status": "Inactive",
            "amountcontributed": "12.00",
            "joindate": "2026-09-01",
            "joined_at": "2026-09-01T12:00:00Z",
            "paymentconfirmed": False,
        },
    }]
    service = MagicMock(return_value=result)
    monkeypatch.setattr(cart_router.cart_service, "get_my_carts", service)

    response = authenticated_client.get("/api/cart/mine")

    assert response.status_code == 200
    assert response.json()[0]["relationship"] == "participant"
    assert response.json()[0]["my_participation"]["status"] == "Inactive"
    service.assert_called_once_with(user_session)


def test_get_mine_route_requires_authentication(client):
    response = client.get("/api/cart/mine")

    assert response.status_code == 401
