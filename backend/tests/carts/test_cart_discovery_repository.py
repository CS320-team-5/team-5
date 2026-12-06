from unittest.mock import MagicMock

from app.repositories import cart_discovery as repository


def test_public_cart_query_enforces_active_and_unexpired_filters():
    db = MagicMock()
    query = db.table.return_value
    for method in ("select", "eq", "gt", "order", "limit"):
        getattr(query, method).return_value = query
    query.execute.return_value.data = []

    repository.list_public_active_carts(db, "2030-01-01T00:00:00+00:00")

    db.table.assert_called_once_with("cart")
    query.eq.assert_called_once_with("status", "Active")
    query.gt.assert_called_once_with("deadline", "2030-01-01T00:00:00+00:00")
    query.select.assert_called_once_with(
        "cartid,storeid,owneruserid,location,pickup_latitude,"
        "pickup_longitude,deadline,status,minimumamount,currentamount,notes,created_at"
    )


def test_participant_aggregation_reads_only_cart_ids_and_returns_counts():
    db = MagicMock()
    query = db.table.return_value
    for method in ("select", "eq", "in_"):
        getattr(query, method).return_value = query
    query.execute.return_value.data = [{"cartid": 3}, {"cartid": 3}, {"cartid": 8}]

    counts = repository.count_active_participants(db, [3, 8])

    assert counts == {3: 2, 8: 1}
    db.table.assert_called_once_with("cartparticipant")
    query.select.assert_called_once_with("cartid")
    query.in_.assert_called_once_with("cartid", [3, 8])
    query.eq.assert_called_once_with("status", "Active")
