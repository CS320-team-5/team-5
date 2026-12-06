from unittest.mock import MagicMock

from app.repositories.message import list_cart_messages


def row(messageid, timestamp):
    return {
        "messageid": messageid,
        "cartid": 3,
        "userid": 7,
        "messagetext": f"Message {messageid}",
        "timestamp": timestamp,
    }


def test_first_page_uses_newest_order_and_returns_chronological_items():
    newest_first = [
        row(4, "2026-12-01T00:00:04+00:00"),
        row(3, "2026-12-01T00:00:03+00:00"),
        row(2, "2026-12-01T00:00:02+00:00"),
        row(1, "2026-12-01T00:00:01+00:00"),
    ]
    query = MagicMock()
    query.select.return_value = query
    query.eq.return_value = query
    query.order.return_value = query
    query.limit.return_value = query
    query.execute.return_value.data = newest_first
    db = MagicMock()
    db.table.return_value = query

    items, has_more = list_cart_messages(db, 3, 3)

    assert [item["messageid"] for item in items] == [2, 3, 4]
    assert has_more is True
    query.order.assert_any_call("timestamp", desc=True)
    query.order.assert_any_call("messageid", desc=True)
    query.limit.assert_called_once_with(4)


def test_older_page_applies_strict_timestamp_and_messageid_cursor():
    query = MagicMock()
    query.select.return_value = query
    query.eq.return_value = query
    query.or_.return_value = query
    query.order.return_value = query
    query.limit.return_value = query
    query.execute.return_value.data = [row(9, "2026-12-01T00:00:00+00:00")]
    db = MagicMock()
    db.table.return_value = query

    items, has_more = list_cart_messages(
        db, 3, 50, "2026-12-01T00:00:00+00:00", 10
    )

    assert [item["messageid"] for item in items] == [9]
    assert has_more is False
    query.or_.assert_called_once_with(
        'timestamp.lt."2026-12-01T00:00:00+00:00",'
        'and(timestamp.eq."2026-12-01T00:00:00+00:00",messageid.lt.10)'
    )
