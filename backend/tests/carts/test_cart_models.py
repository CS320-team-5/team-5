import pytest
from pydantic import ValidationError
from decimal import Decimal

from app.models.cart import CartCreate, CartUpdate

# Checks that a cart cannot have a negative minimum amount.
def test_create_cart_rejects_negative_amount():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            location="Amherst",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="-1.00",
            owneramount="1.00",
        )

# Checks that a store ID of zero is rejected.
def test_create_cart_rejects_invalid_store_id():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=0,
            title="Test Cart",
            location="Amherst",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="25.00",
            owneramount="1.00",
        )

# Checks that pickup descriptions longer than 255 characters are rejected.
def test_create_cart_rejects_long_location():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            location="A" * 256,
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="25.00",
            owneramount="1.00",
        )

# Checks that an unknown cart status is rejected.
def test_update_cart_rejects_invalid_status():
    with pytest.raises(ValidationError):
        CartUpdate(status="Unknown")


def test_update_cart_cannot_reopen_cart():
    with pytest.raises(ValidationError):
        CartUpdate(status="Active")


@pytest.mark.parametrize("capacity", [1, 11, 2.5, "invalid"])
def test_update_cart_rejects_invalid_capacity(capacity):
    with pytest.raises(ValidationError):
        CartUpdate(max_participant_count=capacity)


# Checks that the minimum amount cannot be zero.
def test_create_cart_rejects_zero_minimum():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            location="Amherst",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="0.00",
            owneramount="1.00",
        )


def test_create_cart_requires_positive_owner_contribution():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="25.00",
            owneramount="0.00",
        )


def test_create_cart_requires_owner_contribution():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="25.00",
        )

# Checks that a deadline must be provided when creating a cart.
def test_create_cart_requires_deadline():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            location="Amherst",
            minimumamount="25.00",
            owneramount="1.00",
        )

# Checks that a deadline must include a time zone.
def test_create_cart_rejects_deadline_without_timezone():
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            location="Amherst",
            deadline="2026-12-01T18:00:00",
            minimumamount="25.00",
            owneramount="1.00",
        )

# Checks that valid cart details are accepted.
def test_create_cart_accepts_valid_data():
    cart = CartCreate(
        storeid=1,
        title="Test Cart",
        location="Amherst",
        deadline="2026-12-01T18:00:00-05:00",
        minimumamount="25.00",
        owneramount="1.00",
    )
    assert cart.storeid == 1
    assert cart.minimumamount == 25
    assert cart.deadline.utcoffset() is not None

# Checks that an updated minimum amount must be greater than zero.
@pytest.mark.parametrize("amount", ["-1.00", "0.00"])
def test_update_cart_rejects_nonpositive_minimum(amount):
    with pytest.raises(ValidationError):
        CartUpdate(minimumamount=amount)


def test_create_cart_accepts_long_pickup_description_and_coordinate_pair():
    cart = CartCreate(
        storeid=1,
        title="Test Cart",
        location="Pickup point " * 12,
        pickup_latitude="42.123456",
        pickup_longitude="-71.123456",
        deadline="2026-12-01T18:00:00-05:00",
        minimumamount="25.00",
        owneramount="1.00",
    )
    assert cart.pickup_latitude == Decimal("42.123456")
    assert cart.pickup_longitude == Decimal("-71.123456")


@pytest.mark.parametrize(
    "coordinates",
    [
        {"pickup_latitude": "42.0"},
        {"pickup_longitude": "-71.0"},
        {"pickup_latitude": "90.000001", "pickup_longitude": "0"},
        {"pickup_latitude": "0", "pickup_longitude": "180.000001"},
        {"pickup_latitude": "42.1234567", "pickup_longitude": "-71"},
    ],
)
def test_create_cart_rejects_invalid_pickup_coordinates(coordinates):
    with pytest.raises(ValidationError):
        CartCreate(
            storeid=1,
            title="Test Cart",
            deadline="2026-12-01T18:00:00-05:00",
            minimumamount="25.00",
            owneramount="1.00",
            **coordinates,
        )


def test_update_cart_requires_both_pickup_coordinates():
    with pytest.raises(ValidationError):
        CartUpdate(pickup_latitude="42.0")


def test_update_cart_can_clear_both_pickup_coordinates():
    update = CartUpdate(pickup_latitude=None, pickup_longitude=None)
    assert update.model_dump(exclude_unset=True) == {
        "pickup_latitude": None,
        "pickup_longitude": None,
    }
