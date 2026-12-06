import pytest
from fastapi import HTTPException
from unittest.mock import MagicMock

import app.repositories.cart as cart_repository


# Checks that the repository returns None when no cart is found.
def test_find_cart_returns_none_when_missing(fake_db):
    fake_db.table.return_value.execute.return_value.data = []

    result = cart_repository.find_cart(fake_db, cart_id=999)

    assert result is None


def test_get_my_carts_combines_owned_and_own_participation_history():
    db = MagicMock()
    owned_cart = {
        "cartid": 4, "owneruserid": 7, "storeid": 1,
        "deadline": "2026-12-01T18:00:00Z", "minimumamount": "20.00",
        "currentamount": "10.00", "status": "Active",
    }
    former_cart = {
        "cartid": 2, "owneruserid": 8, "storeid": 1,
        "deadline": "2026-10-01T18:00:00Z", "minimumamount": "20.00",
        "currentamount": "0.00", "status": "Completed",
    }
    owned_query, participation_query, history_query = [MagicMock() for _ in range(3)]
    for query in (owned_query, participation_query, history_query):
        for method in ("select", "eq", "in_"):
            getattr(query, method).return_value = query
    owned_query.execute.return_value.data = [owned_cart]
    participation_query.execute.return_value.data = [
        {
            "cartid": 2, "userid": 7, "status": "Inactive",
            "amountcontributed": "12.00", "joindate": "2026-09-01",
            "joined_at": "2026-09-01T12:00:00Z", "paymentconfirmed": False,
        },
        {
            "cartid": 99, "userid": 9, "status": "Active",
            "amountcontributed": "50.00", "joindate": "2026-09-01",
        },
    ]
    history_query.execute.return_value.data = [former_cart]
    db.table.side_effect = [owned_query, participation_query, history_query]

    result = cart_repository.get_my_carts(db, user_id=7)

    assert [item["cart"]["cartid"] for item in result] == [4, 2]
    assert result[0]["relationship"] == "owner"
    assert result[0]["my_participation"] is None
    assert result[1]["relationship"] == "participant"
    assert result[1]["my_participation"]["userid"] == 7
    assert all(item["cart"]["cartid"] != 99 for item in result)
    participation_query.eq.assert_called_once_with("userid", 7)
    history_query.in_.assert_called_once_with("cartid", [2])


def test_get_my_carts_skips_related_cart_query_when_no_participation():
    db = MagicMock()
    owned_query, participation_query = [MagicMock() for _ in range(2)]
    for query in (owned_query, participation_query):
        query.select.return_value = query
        query.eq.return_value = query
    owned_query.execute.return_value.data = []
    participation_query.execute.return_value.data = []
    db.table.side_effect = [owned_query, participation_query]

    assert cart_repository.get_my_carts(db, user_id=7) == []
    assert db.table.call_count == 2
