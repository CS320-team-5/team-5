from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from decimal import Decimal
from app.services.cart import check_owner
from datetime import datetime, timedelta, timezone
from postgrest.exceptions import APIError
from app.models.cart import Cart, CartCreate, CartUpdate
import app.services.cart as cart_service

FIXED_NOW = datetime(2026, 11, 1, 12, tzinfo=timezone.utc)

# Checks that the owner passes the ownership check.
def test_owner_can_edit_cart():
    cart = SimpleNamespace(owneruserid=1)
    check_owner(cart, user_id=1)

# Checks that someone other than the owner is rejected.
def test_other_user_cannot_edit_cart():
    cart = SimpleNamespace(owneruserid=1)
    with pytest.raises(HTTPException) as error:
        check_owner(cart, user_id=2)
    assert error.value.status_code == 403

# Checks that creation uses the database function without sending an owner ID.
def test_create_cart_calls_owner_function(cart_row, session):
    row = {**cart_row,"owneruserid": 7,"currentamount": "10.50",
    }
    session.user_id = 7
    session.db.rpc.return_value.execute.return_value.data = [row]
    result = cart_service.create_cart(
        body=CartCreate(storeid=1,location="Amherst",deadline="2026-12-01T18:00:00-05:00",minimumamount="25.00",owneramount="10.50",
        ),
        session=session,
    )
    session.db.rpc.assert_called_once_with(
        "create_cart_with_owner",
        {"p_storeid": 1,"p_location": "Amherst","p_deadline": "2026-12-01T18:00:00-05:00","p_minimumamount": "25.00","p_owner_amount": "10.50", "p_notes": None, "p_pickup_latitude": None, "p_pickup_longitude": None,},
    )
    session.db.table.assert_not_called()
    assert result.owneruserid == 7
    assert result.currentamount == Decimal("10.50")

# Checks that another user cannot update or delete the cart, and no database call is made.
@pytest.mark.parametrize("action", ["update", "delete"])
def test_nonowner_cannot_change_cart(
    monkeypatch, cart_row, session, action
):
    cart = Cart(**{
        **cart_row,
        "owneruserid": 2,
    })

    monkeypatch.setattr(
        cart_service, "find_cart", lambda db, cart_id: cart
    )
    with pytest.raises(HTTPException) as error:
        if action == "update":
            cart_service.update_cart(
                body=CartUpdate(location="Boston"),
                cart_id=1,
                session=session,
            )
        else:
            cart_service.delete_cart(
                cart_id=1,
                session=session,
            )
    assert error.value.status_code == 403
    session.db.table.assert_not_called()

# Checks that a past deadline is rejected before anything is saved.
def test_create_past_deadline_does_not_insert(session):
    body = CartCreate(
        storeid=1,
        deadline=FIXED_NOW - timedelta(seconds=1),
        minimumamount="25.00",
        owneramount="1.00",
    )
    with pytest.raises(HTTPException) as error:
        cart_service.create_cart(body=body, session=session)
    assert error.value.status_code == 422
    session.db.table.assert_not_called()

# Checks that a deadline set to the current time is rejected before saving.
def test_create_deadline_equal_to_now_does_not_insert(session):
    body = CartCreate(
        storeid=1, deadline=FIXED_NOW, minimumamount="25.00", owneramount="1.00"
    )
    with pytest.raises(HTTPException) as error:
        cart_service.create_cart(body=body, session=session)
    assert error.value.status_code == 422
    session.db.table.assert_not_called()

# Checks that the history query asks for this owner's past carts, newest first.
def test_history_requests_owner_past_carts_newest_first(session, cart_row):
    row = {**cart_row, "deadline": (FIXED_NOW - timedelta(days=1)).isoformat()}
    query = session.db.table.return_value
    query.execute.return_value.data = [row]
    result = cart_service.get_cart_history(session=session)
    session.db.table.assert_called_once_with("cart")
    query.eq.assert_called_once_with("owneruserid", session.user_id)
    query.lte.assert_called_once_with("deadline", FIXED_NOW.isoformat())
    query.order.assert_called_once_with("deadline", desc=True)
    assert [cart.cartid for cart in result] == [row["cartid"]]

# Checks that no past carts produces an empty history list.
def test_history_without_rows_returns_empty_list(session):
    session.db.table.return_value.execute.return_value.data = []
    assert cart_service.get_cart_history(session=session) == []


def test_my_carts_parses_owned_and_historical_participation(monkeypatch, session, cart_row):
    monkeypatch.setattr(
        cart_service.cart_repository,
        "get_my_carts",
        lambda db, user_id: [{
            "cart": {**cart_row, "owneruserid": 2, "status": "Completed"},
            "relationship": "participant",
            "my_participation": {
                "cartid": 1, "userid": user_id, "status": "Inactive",
                "amountcontributed": "10.00", "joindate": "2026-10-01",
                "paymentconfirmed": False,
            },
        }],
    )

    result = cart_service.get_my_carts(session)

    assert len(result) == 1
    assert result[0].relationship == "participant"
    assert result[0].my_participation.status == "Inactive"


def test_my_carts_uses_authenticated_session_client(session, monkeypatch):
    get_my_carts = MagicMock(return_value=[])
    monkeypatch.setattr(cart_service.cart_repository, "get_my_carts", get_my_carts)

    assert cart_service.get_my_carts(session) == []
    get_my_carts.assert_called_once_with(session.db, session.user_id)


# Checks that a cart cannot be edited at or after its deadline.
@pytest.mark.parametrize("seconds_ago", [0, 1])
def test_expired_cart_cannot_be_edited(monkeypatch, future_cart, session, seconds_ago):
    expired = future_cart.model_copy(update={
        "deadline": FIXED_NOW - timedelta(seconds=seconds_ago)
    })

    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: expired)
    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(location="Boston"), cart_id=1, session=session
        )
    assert error.value.status_code == 409
    session.db.table.assert_not_called()


# Checks that the owner cannot move a deadline into the past.
def test_new_deadline_cannot_be_in_past(full_cart, session):
    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(deadline=FIXED_NOW - timedelta(seconds=1)),
            cart_id=1, session=session,
        )
    assert error.value.status_code == 422
    session.db.table.assert_not_called()

@pytest.mark.parametrize("changes", [
    {"location": "Boston"},
    {"minimumamount": "30.00"},
    {"deadline": FIXED_NOW + timedelta(hours=1)},
    {"status": "Closed"},
    {"location": None},
])

def test_owner_alone_can_change_cart(full_cart, session, changes):
    body = CartUpdate(**changes)
    updated = full_cart.model_copy(update=body.model_dump(exclude_unset=True))
    query = session.db.table.return_value
    query.execute.return_value.data = []  # No other active participants.
    session.db.rpc.return_value.execute.return_value.data = [updated.model_dump(mode="json")]
    result = cart_service.update_cart(body=body, cart_id=1, session=session)
    assert result == updated
    session.db.rpc.assert_called_once()
    assert session.db.rpc.call_args.args[0] == "update_cart_with_rules"

@pytest.mark.parametrize("changes", [
    {"storeid": 2},
    {"location": "Boston"},
    {"minimumamount": "30.00"},
])

def test_participants_prevent_unwanted_updates(
    full_cart, session, changes
):
    query = session.db.table.return_value
    query.execute.return_value.data = [{"userid": 2}]

    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(**changes),
            cart_id=1,
            session=session,
        )

    assert error.value.status_code == 409
    session.db.rpc.assert_not_called()

# Checks that the owner can extend the deadline even after another user joins.
def test_participants_allow_deadline_extension(full_cart, session):
    deadline = full_cart.deadline + timedelta(days=1)
    updated = full_cart.model_copy(update={"deadline": deadline})

    query = session.db.table.return_value
    query.execute.return_value.data = [{"userid": 2}]
    session.db.rpc.return_value.execute.return_value.data = [updated.model_dump(mode="json")]

    result = cart_service.update_cart(
        body=CartUpdate(deadline=deadline),
        cart_id=1,
        session=session,
    )

    assert result.deadline == deadline
    session.db.rpc.assert_called_once()


def test_participants_may_allow_deadline_to_move_earlier(full_cart, session):
    deadline = full_cart.deadline - timedelta(hours=1)
    updated = full_cart.model_copy(update={"deadline": deadline})
    session.db.table.return_value.execute.return_value.data = [{"userid": 2}]
    session.db.rpc.return_value.execute.return_value.data = [updated.model_dump(mode="json")]

    result = cart_service.update_cart(
        body=CartUpdate(deadline=deadline), cart_id=1, session=session,
    )

    assert result.deadline == deadline
    session.db.rpc.assert_called_once()


def test_pickup_coordinate_pair_is_sent_to_update_rpc(full_cart, session):
    body = CartUpdate(pickup_latitude="42.123456", pickup_longitude="-71.123456")
    updated = full_cart.model_copy(update=body.model_dump(exclude_unset=True))
    session.db.table.return_value.execute.return_value.data = []
    session.db.rpc.return_value.execute.return_value.data = [
        updated.model_dump(mode="json")
    ]

    result = cart_service.update_cart(body=body, cart_id=1, session=session)

    assert result == updated
    params = session.db.rpc.call_args.args[1]
    assert params["p_pickup_latitude"] == "42.123456"
    assert params["p_pickup_longitude"] == "-71.123456"
    assert params["p_change_pickup_latitude"] is True
    assert params["p_change_pickup_longitude"] is True


def test_owner_cannot_complete_open_cart(full_cart, session):
    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(status="Completed"), cart_id=1, session=session,
        )
    assert error.value.status_code == 409
    session.db.rpc.assert_not_called()


def test_closed_cart_can_be_completed(monkeypatch, future_cart, session):
    closed = future_cart.model_copy(update={"status": "Closed"})
    completed = closed.model_copy(update={"status": "Completed"})
    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: closed)
    session.db.rpc.return_value.execute.return_value.data = [completed.model_dump(mode="json")]

    result = cart_service.update_cart(
        body=CartUpdate(status="Completed"), cart_id=1, session=session,
    )

    assert result.status == "Completed"
    session.db.rpc.assert_called_once()


@pytest.mark.parametrize("requested_status", ["Completed", "Canceled"])
def test_expired_active_cart_can_take_permitted_final_transition(
    monkeypatch, future_cart, session, requested_status
):
    expired = future_cart.model_copy(update={
        "deadline": FIXED_NOW - timedelta(seconds=1),
    })
    final = expired.model_copy(update={"status": requested_status})
    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: expired)
    session.db.rpc.return_value.execute.return_value.data = [
        final.model_dump(mode="json")
    ]

    result = cart_service.update_cart(
        CartUpdate(status=requested_status), cart_id=1, session=session,
    )

    assert result.status == requested_status
    assert session.db.rpc.call_args.args[0] == "update_cart_with_rules"


def test_expired_active_cart_can_be_closed(monkeypatch, future_cart, session):
    expired = future_cart.model_copy(update={
        "deadline": FIXED_NOW - timedelta(seconds=1),
    })
    closed = expired.model_copy(update={"status": "Closed"})
    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: expired)
    session.db.rpc.return_value.execute.return_value.data = [
        closed.model_dump(mode="json")
    ]

    result = cart_service.update_cart(
        CartUpdate(status="Closed"), cart_id=1, session=session,
    )

    assert result.status == "Closed"
    assert session.db.rpc.call_args.args[0] == "update_cart_with_rules"


def test_closed_cart_can_be_canceled(monkeypatch, future_cart, session):
    closed = future_cart.model_copy(update={"status": "Closed"})
    canceled = closed.model_copy(update={"status": "Canceled"})
    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: closed)
    session.db.rpc.return_value.execute.return_value.data = [
        canceled.model_dump(mode="json")
    ]

    result = cart_service.update_cart(
        CartUpdate(status="Canceled"), cart_id=1, session=session,
    )

    assert result.status == "Canceled"
    assert session.db.rpc.call_args.args[0] == "update_cart_with_rules"


def test_lifecycle_change_must_be_separate_from_detail_update(full_cart, session):
    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(status="Closed", notes="done"),
            cart_id=1, session=session,
        )

    assert error.value.status_code == 422
    session.db.rpc.assert_not_called()


@pytest.mark.parametrize("status", ["Completed", "Canceled"])
def test_final_cart_cannot_be_changed(monkeypatch, future_cart, session, status):
    final_cart = future_cart.model_copy(update={"status": status})
    monkeypatch.setattr(cart_service, "find_cart", lambda db, cart_id: final_cart)

    with pytest.raises(HTTPException) as error:
        cart_service.update_cart(
            body=CartUpdate(notes="after final"), cart_id=1, session=session,
        )

    assert error.value.status_code == 409
    session.db.rpc.assert_not_called()


# Checks that ended carts cannot be deleted, preserving their history.
@pytest.mark.parametrize("seconds_ago", [0, 1])
def test_delete_rejects_ended_cart(
    monkeypatch, future_cart, session, seconds_ago
):
    expired = future_cart.model_copy(update={
        "deadline": FIXED_NOW - timedelta(seconds=seconds_ago),
    })


    monkeypatch.setattr(
        cart_service, "find_cart", lambda db, cart_id: expired
    )
    with pytest.raises(HTTPException) as error:
        cart_service.delete_cart(cart_id=1, session=session)

    assert error.value.status_code == 409
    session.db.table.assert_not_called()


def test_owner_delete_uses_transactional_delete_or_cancel_rpc(
    full_cart, session
):
    session.db.rpc.return_value.execute.return_value.data = [True]

    assert cart_service.delete_cart(cart_id=full_cart.cartid, session=session) is None

    session.db.rpc.assert_called_once_with(
        "delete_or_cancel_cart", {"p_cartid": full_cart.cartid}
    )

# Checks that the service reports a missing cart as not found.
def test_get_cart_returns_404_when_missing(fake_db):
    fake_db.table.return_value.execute.return_value.data = []

    with pytest.raises(HTTPException) as error:
        cart_service.get_cart(db=fake_db, cart_id=999)

    assert error.value.status_code == 404

# Checks that database permission errors become a forbidden response.
def test_get_cart_handles_database_permission_error(fake_db):
    fake_db.table.return_value.execute.side_effect = APIError({
        "code": "42501",
        "message": "Private database details",
        "details": None,
        "hint": None,
    })

    with pytest.raises(HTTPException) as error:
        cart_service.get_cart(db=fake_db, cart_id=1)

    assert error.value.status_code == 403
    assert "Private database details" not in error.value.detail
