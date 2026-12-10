from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.models.message import MessageCreate
from app.services import message as service


def test_only_accessible_carts_are_returned(monkeypatch, user_session):
    expected = [{"cartid": 3, "title": None, "owneruserid": 7, "status": "Active",
                 "deadline": "2026-12-01T00:00:00+00:00", "location": "Lobby",
                 "pickup_latitude": None, "pickup_longitude": None,
                 "storeid": 2, "minimumamount": "50.00", "currentamount": "10.00"}]
    get_carts = MagicMock(return_value=expected)
    monkeypatch.setattr(service.repository, "list_message_carts", get_carts)
    assert [
        row.model_dump(mode="json")
        for row in service.get_message_carts(user_session)
    ] == [{
        **expected[0],
        "title": None,
        "deadline": "2026-12-01T00:00:00Z",
        "notes": None,
        "created_at": None,
        "max_cart_participants": None,
        "curr_participant_count": None,
        "max_participant_count": None,
    }]
    get_carts.assert_called_once_with(user_session.db, 7)


@pytest.mark.parametrize("status", ["Completed", "Canceled"])
def test_cannot_send_when_cart_final(monkeypatch, user_session, status):
    deadline = datetime.now(timezone.utc) + timedelta(days=1)
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {
        "owneruserid": 7, "status": status, "deadline": deadline.isoformat()
    })
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    insert = MagicMock()
    monkeypatch.setattr(service.repository, "create_message", insert)
    with pytest.raises(HTTPException) as exc:
        service.create_cart_message(user_session, 3, MessageCreate(messagetext="Hello"))
    assert exc.value.status_code == 409
    insert.assert_not_called()


@pytest.mark.parametrize("status,expired", [("Active", False), ("Active", True), ("Closed", False)])
def test_active_members_can_message_active_or_closed_carts(
    monkeypatch, user_session, status, expired
):
    deadline = datetime.now(timezone.utc) + timedelta(days=-1 if expired else 1)
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {
        "owneruserid": 99, "status": status, "deadline": deadline.isoformat()
    })
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    insert = MagicMock(return_value={
        "messageid": 11, "cartid": 3, "userid": user_session.user_id,
        "messagetext": "Hello", "timestamp": "2026-10-29T12:00:00+00:00",
    })
    monkeypatch.setattr(service.repository, "create_message", insert)

    result = service.create_cart_message(
        user_session, 3, MessageCreate(messagetext="Hello")
    )

    assert result.messageid == 11
    insert.assert_called_once()
