from types import SimpleNamespace
from unittest.mock import Mock

import pandas as pd
import pytest
from fastapi import HTTPException

from app.services import statistics_service as svc


def response(rows):
    return SimpleNamespace(data=rows)


@pytest.fixture
def db():
    return object()


@pytest.fixture
def reviews(monkeypatch):
    rows = [
        {"targetuserid": 1, "rating": 5},
        {"targetuserid": 1, "rating": 3},
    ]
    monkeypatch.setattr(
        svc.repository, "get_review_table", Mock(return_value=response(rows))
    )


@pytest.fixture
def participants(monkeypatch):
    rows = [
        {"cartid": 10, "userid": 1, "amountcontributed": 20.0},
        {"cartid": 10, "userid": 2, "amountcontributed": 80.0},
        {"cartid": 11, "userid": 1, "amountcontributed": 40.0},
    ]
    def get_participants(db, cart_id=None, user_id=None, status=None):
        result = rows
        if cart_id is not None:
            result = [row for row in result if row["cartid"] == cart_id]
        if user_id is not None:
            result = [row for row in result if row["userid"] == user_id]
        return response(result)

    monkeypatch.setattr(svc.repository, "get_cart_participants_table", get_participants)


@pytest.fixture
def carts(monkeypatch):
    rows = [
        {"cartid": 10, "storeid": 8, "status": "Active", "currentamount": 100.0},
        {"cartid": 11, "storeid": 8, "status": "Active", "currentamount": 40.0},
        {"cartid": 12, "storeid": 9, "status": "Active", "currentamount": 100.0},
    ]

    def get_carts_table(db, **filters):
        result = rows
        for key, value in filters.items():
            column = {"store_id": "storeid", "status": "status"}.get(key)
            if column:
                result = [row for row in result if row[column] == value]
        return response(result)

    monkeypatch.setattr(svc.repository, "get_carts_table", get_carts_table)


def test_union_removes_duplicate_rows():
    result = svc.union(pd.DataFrame({"x": [1, 2]}), pd.DataFrame({"x": [2, 3]}))
    assert result["x"].tolist() == [1, 2, 3]


def test_join_matches_shared_cart_id():
    result = svc.join(
        pd.DataFrame({"cartid": [10], "storeid": [8]}),
        pd.DataFrame({"cartid": [10], "amountcontributed": [20]}),
        on="cartid",
    )
    assert result.loc[0, "amountcontributed"] == 20
    assert result.loc[0, "storeid"] == 8


def test_to_dataframe():
    assert svc.to_dataframe(response([{"x": 1}])).loc[0, "x"] == 1


def test_average_rating_filters_target_user(db, reviews):
    assert svc.avg_rating_of_a_user(db, 1) == pytest.approx(4.0)
    svc.repository.get_review_table.assert_called_once_with(db, target_user_id=1)


def test_average_rating_empty(db, monkeypatch):
    monkeypatch.setattr(
        svc.repository, "get_review_table", lambda *args, **kwargs: response([])
    )
    assert svc.avg_rating_of_a_user(db, 1) is None


def test_contribution_to_specific_cart(db, participants):
    assert svc.total_contribution_by_user_in_cart(db, 1, 10) == pytest.approx(20.0)


def test_user_contributions_and_average(db, participants):
    assert svc.total_contributions_by_user(db, 1) == pytest.approx(60.0)
    assert svc.average_contribution_by_user(db, 1) == pytest.approx(30.0)
    assert svc.average_contribution_by_user(db, 99) is None


def test_empty_contributions(db, monkeypatch):
    monkeypatch.setattr(
        svc.repository,
        "get_cart_participants_table",
        lambda *args, **kwargs: response([]),
    )
    assert svc.total_contributions_by_user(db, 1) == 0.0
    assert svc.average_contribution_by_user(db, 1) is None
    assert svc.total_contribution_by_user_in_cart(db, 1, 10) == 0.0


def test_enterprise_locations_uses_named_filter(db, monkeypatch):
    query = Mock(return_value=response([{"storeid": 1}, {"storeid": 2}]))
    monkeypatch.setattr(svc.repository, "get_stores_table", query)
    assert svc.total_number_of_locations_per_enterprise(db, "A") == 2
    query.assert_called_once_with(db, enterprise_name="A")


def test_open_carts_query_uses_active_status_and_deadline(db, monkeypatch):
    query = Mock(return_value=response([{"cartid": 10}, {"cartid": 11}]))
    monkeypatch.setattr(svc.repository, "get_carts_table", query)
    assert svc.total_open_carts_by_store(db, 8) == 2
    kwargs = query.call_args.kwargs
    assert kwargs["store_id"] == 8 and kwargs["status"] == "Active"
    assert "deadline_after" in kwargs


def test_store_contributions_use_public_cart_aggregate(db, carts):
    assert svc.total_contributions_at_store(db, 8) == pytest.approx(140.0)
    assert svc.total_open_carts_by_store(db, 9) == 1


def test_service_error_handler_preserves_http_exception():
    original = HTTPException(status_code=404, detail="missing")
    with pytest.raises(HTTPException) as exc:
        svc.error_handler(original)
    assert exc.value is original


def test_service_error_handler_unexpected_error():
    with pytest.raises(HTTPException) as exc:
        svc.error_handler(RuntimeError("failure"))
    assert exc.value.status_code == 500


def test_user_response_builder(db, monkeypatch):
    monkeypatch.setattr(svc, "total_contributions_by_user", lambda *_: 60.0)
    monkeypatch.setattr(svc, "average_contribution_by_user", lambda *_: 30.0)
    monkeypatch.setattr(svc, "avg_rating_of_a_user", lambda *_: 4.0)
    monkeypatch.setattr(svc.repository, "get_user_participation_summary", lambda *_: (3, 1))
    monkeypatch.setattr(svc.repository, "get_review_table", lambda *_, **__: response([
        {"reviewid": 1, "rating": 4}, {"reviewid": 2, "rating": 5},
    ]))
    model = svc.get_user_statistics(db, 1)
    assert model.model_dump() == {
        "user_id": 1,
        "total_contributions": 60.0,
        "average_contribution": 30.0,
        "average_rating": 4.0,
        "reviews_received": 2,
        "carts_participated": 3,
        "completed_carts": 1,
    }


def test_cart_response_builder(db, monkeypatch):
    monkeypatch.setattr(svc, "total_contribution_by_user_in_cart", lambda *_: 20.0)
    model = svc.get_user_cart_statistics(db, 1, 10)
    assert model.cart_id == 10 and model.user_id == 1
    assert model.total_contribution == 20.0


def test_store_response_builder(db, monkeypatch):
    monkeypatch.setattr(svc, "total_open_carts_by_store", lambda *_: 2)
    monkeypatch.setattr(svc, "total_contributions_at_store", lambda *_: 140.0)
    model = svc.get_store_statistics(db, 8)
    assert model.total_open_carts == 2 and model.total_contributions == 140.0


def test_enterprise_response_builder(db, monkeypatch):
    monkeypatch.setattr(svc, "total_number_of_locations_per_enterprise", lambda *_: 2)
    model = svc.get_enterprise_statistics(db, "A")
    assert model.enterprise_name == "A" and model.total_locations == 2
