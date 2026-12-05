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
