import pytest
from fastapi import HTTPException

import app.repositories.cart as cart_repository


# Checks that the repository returns None when no cart is found.
def test_find_cart_returns_none_when_missing(fake_db):
    fake_db.table.return_value.execute.return_value.data = []

    result = cart_repository.find_cart(fake_db, cart_id=999)

    assert result is None


@pytest.mark.parametrize(("method", "function", "params"), [
    ("update_cart_title", "update_cart_title", {"p_cartid": 7, "p_title": "Dinner"}),
    ("update_cart_minimum", "update_cart_minimum", {"p_cartid": 7, "p_minimumamount": "40.00"}),
    ("update_cart_capacity", "update_cart_capacity", {"p_cartid": 7, "p_max_participant_count": 5}),
    ("transfer_cart_ownership", "transfer_cart_ownership", {
        "p_cartid": 7, "p_new_owner_userid": 8,
    }),
])
def test_cart_edit_repositories_call_guarded_functions(
    fake_db, method, function, params
):
    repo_method = getattr(cart_repository, method)
    if method == "update_cart_title":
        repo_method(fake_db, 7, "Dinner")
    elif method == "update_cart_minimum":
        repo_method(fake_db, 7, "40.00")
    elif method == "update_cart_capacity":
        repo_method(fake_db, 7, 5)
    else:
        repo_method(fake_db, 7, 8)

    fake_db.rpc.assert_called_once_with(function, params)
