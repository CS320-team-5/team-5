from unittest.mock import MagicMock

import pytest

from app.repositories import statistics_repository as repo


@pytest.fixture
def fake_db():
    client = MagicMock()
    query = client.table.return_value
    for method in ("select", "eq", "gt"):
        getattr(query, method).return_value = query
    query.execute.return_value.data = [{"test": True}]
    return client, query


@pytest.mark.parametrize(
    "function,table",
    [
        ("get_users_table", "users"),
        ("get_carts_table", "cart"),
        ("get_stores_table", "store"),
        ("get_cart_participants_table", "cartparticipant"),
        ("get_review_table", "review"),
    ],
)
def test_fetch_entire_table(fake_db, function, table):
    client, query = fake_db
    response = getattr(repo, function)(client)
    assert response.data == [{"test": True}]
    client.table.assert_called_once_with(table)
    query.select.assert_called_once_with("*")


@pytest.mark.parametrize(
    "function,kwargs,column,value",
    [
        ("get_users_table", {"user_id": 5}, "userid", 5),
        ("get_carts_table", {"cart_id": 7}, "cartid", 7),
        ("get_carts_table", {"store_id": 3}, "storeid", 3),
        ("get_carts_table", {"status": "Active"}, "status", "Active"),
        ("get_stores_table", {"store_id": 3}, "storeid", 3),
        ("get_stores_table", {"enterprise_name": "Example"}, "enterprisename", "Example"),
        ("get_cart_participants_table", {"user_id": 5}, "userid", 5),
        ("get_cart_participants_table", {"cart_id": 7}, "cartid", 7),
        ("get_cart_participants_table", {"status": "Active"}, "status", "Active"),
        ("get_review_table", {"review_id": 5}, "reviewid", 5),
        ("get_review_table", {"target_user_id": 5}, "targetuserid", 5),
    ],
)
def test_repository_filters(fake_db, function, kwargs, column, value):
    client, query = fake_db
    assert getattr(repo, function)(client, **kwargs).data == [{"test": True}]
    query.eq.assert_any_call(column, value)


def test_cart_query_filters_active_deadline_and_store(fake_db):
    client, query = fake_db
    repo.get_carts_table(
        client,
        store_id=8,
        status="Active",
        deadline_after="2030-01-01T00:00:00+00:00",
    )
    query.eq.assert_any_call("storeid", 8)
    query.eq.assert_any_call("status", "Active")
    query.gt.assert_called_once_with("deadline", "2030-01-01T00:00:00+00:00")


def test_cart_participants_filters_by_both_keys(fake_db):
    client, query = fake_db
    repo.get_cart_participants_table(client, cart_id=7, user_id=5)
    query.eq.assert_any_call("cartid", 7)
    query.eq.assert_any_call("userid", 5)
