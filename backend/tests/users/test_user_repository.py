from unittest.mock import MagicMock

from app.repositories.user import (
    PUBLIC_USER_COLUMNS,
    get_public_completed_cart_count,
    get_my_cart_activity,
    get_user,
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


def _query(rows):
    query = MagicMock()
    query.select.return_value = query
    query.eq.return_value = query
    query.in_.return_value = query
    query.execute.return_value.data = rows
    return query


def test_my_activity_includes_inactive_own_records_and_owned_carts_only(fake_db):
    participants = _query([{
        "cartid": 1,
        "status": "Inactive",
        "amountcontributed": "10.00",
        "paymentconfirmed": True,
        "joindate": "2026-01-01",
    }])
    owned_ids = _query([{"cartid": 2}])
    carts = _query([
        {
            "cartid": 1,
            "status": "Completed",
            "deadline": "2026-12-01T00:00:00Z",
            "owneruserid": 9,
            "storeid": 3,
        },
        {
            "cartid": 2,
            "status": "Canceled",
            "deadline": "2026-12-31T00:00:00Z",
            "owneruserid": 2,
            "storeid": 4,
        },
    ])
    fake_db.table.side_effect = [participants, owned_ids, carts]

    result = get_my_cart_activity(fake_db, 2)

    assert result == [
        {
            "cartid": 1,
            "status": "Completed",
            "deadline": "2026-12-01T00:00:00Z",
            "owneruserid": 9,
            "storeid": 3,
            "participant_status": "Inactive",
            "amountcontributed": "10.00",
            "paymentconfirmed": True,
            "joindate": "2026-01-01",
        },
        {
            "cartid": 2,
            "status": "Canceled",
            "deadline": "2026-12-31T00:00:00Z",
            "owneruserid": 2,
            "storeid": 4,
            "participant_status": None,
            "amountcontributed": None,
            "paymentconfirmed": None,
            "joindate": None,
        },
    ]
    participants.select.assert_called_once_with(
        "cartid,status,amountcontributed,paymentconfirmed,joindate"
    )
    participants.eq.assert_called_once_with("userid", 2)
    assert carts.select.call_args.args[0] == "cartid,status,deadline,owneruserid,storeid"


def test_public_completed_cart_count_deduplicates_owned_and_joined_carts(fake_db):
    participants = _query([{"cartid": 1}, {"cartid": 2}])
    owned = _query([{"cartid": 1}, {"cartid": 3}])
    completed = _query([{"cartid": 1}, {"cartid": 2}])
    fake_db.table.side_effect = [participants, owned, completed]

    assert get_public_completed_cart_count(fake_db, 7) == 2
    assert participants.select.call_args.args[0] == "cartid"
    assert participants.eq.call_args.args == ("userid", 7)
    assert completed.in_.call_args.args == ("cartid", [1, 2, 3])
    assert completed.eq.call_args.args == ("status", "Completed")


def test_my_activity_ignores_non_finite_historical_join_date(fake_db):
    participants = _query([{
        "cartid": 1,
        "status": "Inactive",
        "amountcontributed": "10.00",
        "paymentconfirmed": False,
        "joindate": "infinity",
    }])
    owned_ids = _query([])
    carts = _query([{
        "cartid": 1,
        "status": "Completed",
        "deadline": "2026-12-01T00:00:00Z",
        "owneruserid": 9,
        "storeid": 3,
    }])
    fake_db.table.side_effect = [participants, owned_ids, carts]

    result = get_my_cart_activity(fake_db, 7)

    assert result[0]["joindate"] is None
