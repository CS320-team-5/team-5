from unittest.mock import MagicMock

from app.repositories.user import (
    PUBLIC_USER_COLUMNS,
    get_user,
    get_user_activity,
    update_user,
)


def test_get_user_selects_only_public_columns(fake_db, user_row):
    query = fake_db.table.return_value
    query.execute.return_value.data = [user_row]

    result = get_user(fake_db, 7)

    assert result == user_row
    fake_db.table.assert_called_once_with("users")
    query.select.assert_called_once_with("userid,name,location,deleted_at")
    query.eq.assert_called_once_with("userid", 7)
    query.limit.assert_called_once_with(1)
    assert "authid" not in PUBLIC_USER_COLUMNS


def test_get_user_returns_none_when_missing(fake_db):
    fake_db.table.return_value.execute.return_value.data = []
    assert get_user(fake_db, 999) is None


def test_update_user_targets_only_requested_id(fake_db, user_row):
    query = fake_db.table.return_value
    query.execute.return_value.data = [{**user_row, "name": "Changed"}]

    result = update_user(fake_db, 7, {"name": "Changed"})

    assert result["name"] == "Changed"
    fake_db.table.assert_called_once_with("users")
    query.update.assert_called_once_with({"name": "Changed"})
    query.eq.assert_called_once_with("userid", 7)
    query.select.assert_called_once_with(PUBLIC_USER_COLUMNS)


def test_update_missing_user_returns_none(fake_db):
    fake_db.table.return_value.execute.return_value.data = []
    assert update_user(fake_db, 7, {"name": "New"}) is None


def test_get_user_activity_combines_owned_and_joined_carts(fake_db):
    participant_query = MagicMock()
    owned_cart_query = MagicMock()
    joined_cart_query = MagicMock()
    participant_row = {
        "cartid": 2,
        "status": "Inactive",
        "amountcontributed": "25.00",
        "paymentconfirmed": True,
        "joindate": "2025-01-03",
    }
    participant_query.select.return_value = participant_query
    participant_query.eq.return_value = participant_query
    participant_query.execute.return_value.data = [participant_row]
    owned_cart_query.select.return_value = owned_cart_query
    owned_cart_query.eq.return_value = owned_cart_query
    owned_cart_query.execute.return_value.data = [{
        "cartid": 1,
        "status": "Active",
        "deadline": "2025-01-04T12:00:00Z",
        "owneruserid": 7,
        "storeid": 3,
    }]
    joined_cart_query.select.return_value = joined_cart_query
    joined_cart_query.in_.return_value = joined_cart_query
    joined_cart_query.execute.return_value.data = [{
        "cartid": 2,
        "status": "Completed",
        "deadline": "2025-01-04T12:00:00Z",
        "owneruserid": 8,
        "storeid": 4,
    }]
    cart_queries = iter([owned_cart_query, joined_cart_query])
    fake_db.table.side_effect = lambda table: (
        participant_query if table == "cartparticipant" else next(cart_queries)
    )

    result = get_user_activity(fake_db, 7)

    participant_query.eq.assert_called_once_with("userid", 7)
    owned_cart_query.eq.assert_called_once_with("owneruserid", 7)
    joined_cart_query.in_.assert_called_once_with("cartid", [2])
    assert result == [
        {
            "cartid": 1,
            "status": "Active",
            "deadline": "2025-01-04T12:00:00Z",
            "owneruserid": 7,
            "storeid": 3,
            "participant_status": None,
            "amountcontributed": None,
            "paymentconfirmed": None,
            "joindate": None,
        },
        {
            "cartid": 2,
            "status": "Completed",
            "deadline": "2025-01-04T12:00:00Z",
            "owneruserid": 8,
            "storeid": 4,
            "participant_status": "Inactive",
            "amountcontributed": "25.00",
            "paymentconfirmed": True,
            "joindate": "2025-01-03",
        },
    ]
