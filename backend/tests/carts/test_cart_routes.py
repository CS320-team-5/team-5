import app.routers.cart as cart_module


# Checks that a future cart deletion request is handled transactionally by RPC.
def test_delete_future_cart(full_cart, session):
    session.db.rpc.return_value.execute.return_value.data = True

    response = cart_module.delete_cart(
        cart_id=1,
        session=session,
    )

    assert response.status_code == 204
    assert response.body == b""
    session.db.rpc.assert_called_once_with(
        "delete_or_cancel_cart", {"p_cartid": full_cart.cartid}
    )


def test_transfer_cart_ownership_route(authenticated_client, full_cart, monkeypatch):
    transferred = full_cart.model_copy(update={"owneruserid": 8})
    monkeypatch.setattr(
        cart_module.cart_service,
        "transfer_cart_ownership",
        lambda cart_id, body, session: transferred,
    )

    response = authenticated_client.patch(
        "/api/cart/1/owner",
        json={"new_owner_userid": 8},
    )

    assert response.status_code == 200
    assert response.json()["owneruserid"] == 8


def test_update_cart_capacity_uses_existing_patch_route(
    authenticated_client, full_cart, monkeypatch
):
    updated = full_cart.model_copy(update={"max_participant_count": 5})
    monkeypatch.setattr(
        cart_module.cart_service,
        "update_cart",
        lambda body, cart_id, session: updated,
    )

    response = authenticated_client.patch(
        "/api/cart/1",
        json={"max_participant_count": 5},
    )

    assert response.status_code == 200
    assert response.json()["max_participant_count"] == 5
