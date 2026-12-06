from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.models.message import MessageCreate, MessageUpdate
from app.services import message as service


ROW = {
    "messageid": 11, "cartid": 3, "userid": 7,
    "messagetext": "Hello", "timestamp": "2026-10-29T12:00:00+00:00",
}


def test_owner_can_send(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {
        "owneruserid": 7, "status": "Active", "deadline": "2099-12-01T00:00:00+00:00"
    })
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    create = MagicMock(return_value=ROW)
    monkeypatch.setattr(service.repository, "create_message", create)
    result = service.create_cart_message(user_session, 3, MessageCreate(messagetext="Hello"))
    assert result.messageid == 11
    create.assert_called_once_with(user_session.db, 3, 7, "Hello")


def test_active_participant_can_read(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 6})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    monkeypatch.setattr(service.repository, "list_cart_messages", lambda db, cid, limit, ts=None, mid=None: ([ROW], False))
    page = service.get_cart_messages(user_session, 3, 50)
    assert page.items[0].messageid == 11
    assert page.next_cursor is None


def test_message_page_returns_cursor_for_older_messages(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 6})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    monkeypatch.setattr(service.repository, "list_cart_messages", lambda db, cid, limit, ts=None, mid=None: ([ROW], True))
    page = service.get_cart_messages(user_session, 3, 50)
    assert page.next_cursor.messageid == ROW["messageid"]
    assert page.next_cursor.timestamp.isoformat() == ROW["timestamp"]


def test_message_page_passes_both_cursor_values_to_repository(monkeypatch, user_session):
    from datetime import datetime, timezone

    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 6})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    list_messages = MagicMock(return_value=([], False))
    monkeypatch.setattr(service.repository, "list_cart_messages", list_messages)
    timestamp = datetime(2026, 12, 1, tzinfo=timezone.utc)
    service.get_cart_messages(user_session, 3, 20, timestamp, 9)
    list_messages.assert_called_once_with(user_session.db, 3, 20, timestamp.isoformat(), 9)


def test_nonmember_cannot_read(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 6})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: False)
    with pytest.raises(HTTPException) as e:
        service.get_cart_messages(user_session, 3, 50)
    assert e.value.status_code == 403


def test_cursor_fields_must_be_supplied_together(user_session):
    with pytest.raises(HTTPException) as e:
        service.get_cart_messages(user_session, 3, 50, before_messageid=11)
    assert e.value.status_code == 422


def test_missing_cart(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: None)
    with pytest.raises(HTTPException) as e:
        service.get_cart_messages(user_session, 3, 50)
    assert e.value.status_code == 404


def test_cannot_edit_other_user_message(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_message", lambda db, mid: {**ROW, "userid": 6})
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 7})
    with pytest.raises(HTTPException) as e:
        service.update_message(user_session, 11, MessageUpdate(messagetext="Changed"))
    assert e.value.status_code == 403


def test_own_edit_updates_only_message_text(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_message", lambda db, mid: ROW)
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 7})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    update = MagicMock(return_value={**ROW, "messagetext": "Changed"})
    monkeypatch.setattr(service.repository, "update_message", update)
    assert service.update_message(user_session, 11, MessageUpdate(messagetext="Changed")).messagetext == "Changed"
    update.assert_called_once_with(user_session.db, 11, 7, "Changed")


def test_own_delete(monkeypatch, user_session):
    monkeypatch.setattr(service.repository, "find_message", lambda db, mid: ROW)
    monkeypatch.setattr(service.repository, "find_cart", lambda db, cid: {"owneruserid": 7})
    monkeypatch.setattr(service.repository, "find_active_participant", lambda db, cid, uid: True)
    delete = MagicMock(return_value=True)
    monkeypatch.setattr(service.repository, "delete_message", delete)
    service.delete_message(user_session, 11)
    delete.assert_called_once_with(user_session.db, 11, 7)
