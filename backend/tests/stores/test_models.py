from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.models.store import Store, StoreCreate, StoreUpdate

VALID = {
    "enterprisename": "Corner Market",
    "storetype": "Grocery",
    "address": "123 Main Street",
    "minimumorderamount": Decimal("10.50"),
}


def test_create_accepts_valid_fields():
    store = StoreCreate(**VALID)
    assert store.enterprisename == "Corner Market"
    assert store.minimumorderamount == Decimal("10.50")


@pytest.mark.parametrize(
    "missing",
    ["enterprisename", "storetype", "minimumorderamount"],
)
def test_create_requires_required_fields(missing):
    values = {key: value for key, value in VALID.items() if key != missing}
    with pytest.raises(ValidationError):
        StoreCreate(**values)


@pytest.mark.parametrize("field", ["enterprisename", "storetype", "address"])
def test_create_rejects_empty_strings(field):
    with pytest.raises(ValidationError):
        StoreCreate(**{**VALID, field: ""})


def test_create_rejects_negative_amount():
    with pytest.raises(ValidationError):
        StoreCreate(**{**VALID, "minimumorderamount": Decimal("-0.01")})


def test_create_rejects_unrecognized_fields():
    with pytest.raises(ValidationError):
        StoreCreate(**VALID, unexpected="value")


def test_update_allows_empty_payload():
    assert StoreUpdate().model_dump(exclude_unset=True) == {}


def test_update_allows_partial_payload():
    update = StoreUpdate(address="456 Oak Road")
    assert update.model_dump(exclude_unset=True) == {"address": "456 Oak Road"}


@pytest.mark.parametrize("field", ["enterprisename", "storetype", "address"])
def test_update_rejects_empty_strings(field):
    with pytest.raises(ValidationError):
        StoreUpdate(**{field: ""})


def test_update_rejects_negative_amount():
    with pytest.raises(ValidationError):
        StoreUpdate(minimumorderamount=-1)


def test_update_accepts_explicit_none_at_model_layer():
    # The service layer, not the Pydantic model, rejects explicit nulls.
    assert StoreUpdate(address=None).model_dump(exclude_unset=True) == {"address": None}


@pytest.mark.parametrize("store_id", [0, -1])
def test_store_rejects_nonpositive_ids(store_id):
    with pytest.raises(ValidationError):
        Store(**VALID, storeid=store_id)


def test_store_accepts_positive_id():
    assert Store(**VALID, storeid=8).storeid == 8

# Online stores can be created without a physical address.
def test_create_allows_missing_address():
    values = {key: value for key, value in VALID.items()
        if key != "address"
    }
    store = StoreCreate(**values)
    assert store.address is None


def test_store_accepts_proposed_name_and_address_lengths():
    store = StoreCreate(
        enterprisename="S" * 100,
        storetype="groceries",
        address="A" * 255,
        minimumorderamount="0.00",
        latitude="42.123456",
        longitude="-71.123456",
    )
    assert len(store.enterprisename) == 100
    assert len(store.address) == 255
    assert store.latitude == Decimal("42.123456")


@pytest.mark.parametrize(
    "field,value",
    [
        ("enterprisename", "S" * 101),
        ("address", "A" * 256),
        ("storetype", "T" * 21),
        ("latitude", "90.000001"),
        ("longitude", "180.000001"),
        ("latitude", "42.1234567"),
    ],
)
def test_create_rejects_values_outside_store_schema(field, value):
    with pytest.raises(ValidationError):
        StoreCreate(**{**VALID, field: value})


@pytest.mark.parametrize(
    "coordinates",
    [
        {"latitude": "42.0"},
        {"longitude": "-71.0"},
    ],
)
def test_create_requires_store_coordinate_pair(coordinates):
    with pytest.raises(ValidationError):
        StoreCreate(**VALID, **coordinates)


def test_update_requires_coordinate_pair():
    with pytest.raises(ValidationError):
        StoreUpdate(latitude="42.0")


def test_update_accepts_setting_or_clearing_coordinate_pair():
    assert StoreUpdate(latitude="42", longitude="-71").latitude == Decimal("42")
    assert StoreUpdate(latitude=None, longitude=None).model_dump(
        exclude_unset=True
    ) == {"latitude": None, "longitude": None}
