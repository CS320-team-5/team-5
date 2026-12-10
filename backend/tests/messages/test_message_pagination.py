from unittest.mock import MagicMock

import pytest

from app.repositories import message as repository
from app.services import message as service


ROW = {
    "messageid": 12,
    "cartid": 3,
    "userid": 7,
    "messagetext": "Hello",
    "timestamp": "2026-10-29T12:00:00+00:00",
}


def test_page_handles_identical_timestamps(fake_db):
    query = fake_db.table.return_value
    query.or_.return_value = query
    query.execute.return_value.data = [
        ROW,
        {**ROW, "messageid": 11},
        {**ROW, "messageid": 10},
    ]
    messages, has_more = repository.list_cart_message_page(
        fake_db, 3, 2, ROW["timestamp"], 13
    )
    assert [message["messageid"] for message in messages] == [11, 12]
    assert has_more is True
    query.or_.assert_called_once_with(
        'timestamp.lt."2026-10-29T12:00:00+00:00",'
        'and(timestamp.eq."2026-10-29T12:00:00+00:00",messageid.lt.13)'
    )


@pytest.mark.parametrize("has_more", [True, False])
def test_service_returns_cursor_only_when_needed(
    monkeypatch, user_session, has_more
):
    monkeypatch.setattr(
        service.repository, "find_cart", lambda *_: {"cartid": 3}
    )
    monkeypatch.setattr(
        service.repository, "find_active_participant", lambda *_: True
    )
    monkeypatch.setattr(
        service.repository,
        "list_cart_message_page",
        MagicMock(return_value=([ROW], has_more)),
    )
    page = service.get_cart_message_page(user_session, 3, 1)
    assert page.items[0].messageid == 12
    if has_more:
        assert page.next_cursor.messageid == 12
    else:
        assert page.next_cursor is None


@pytest.mark.parametrize("query", [
    "before_messageid=12",
    "before_timestamp=2026-01-01T00:00:00Z",
    "before_timestamp=invalid&before_messageid=12",
    "limit=101",
])
def test_invalid_pagination_query(authenticated_client, query):
    response = authenticated_client.get(
        f"/api/message/cart/3/page?{query}"
    )
    assert response.status_code == 422


def test_pagination_requires_login(client):
    assert client.get("/api/message/cart/3/page").status_code == 401