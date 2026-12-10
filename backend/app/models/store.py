from decimal import Decimal
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _validate_coordinate_pair(model: BaseModel, *, partial: bool = False):
    fields = {"latitude", "longitude"}
    supplied = model.model_fields_set & fields
    latitude = model.latitude
    longitude = model.longitude

    if partial and supplied and supplied != fields:
        raise ValueError("Latitude and longitude must be updated together")
    if (latitude is None) != (longitude is None):
        raise ValueError("Latitude and longitude must both be set or both be null")
    return model


class StoreCreate(BaseModel):
    """Fields sent when creating a store."""
    model_config = ConfigDict(extra="forbid")

    enterprisename: str = Field(min_length=1, max_length=100)
    storetype: str = Field(min_length=1, max_length=20)
    address: str | None = Field(default=None, min_length=1, max_length=255)
    minimumorderamount: Decimal = Field(ge=0, max_digits=10, decimal_places=2)
    latitude: Decimal | None = Field(
        default=None, ge=Decimal("-90"), le=Decimal("90"),
        max_digits=9, decimal_places=6,
    )
    longitude: Decimal | None = Field(
        default=None, ge=Decimal("-180"), le=Decimal("180"),
        max_digits=9, decimal_places=6,
    )

    @model_validator(mode="after")
    def coordinates_are_a_pair(self):
        return _validate_coordinate_pair(self)


class StoreUpdate(BaseModel):
    """Only supplied fields are updated."""
    model_config = ConfigDict(extra="forbid")

    enterprisename: str | None = Field(default=None, min_length=1, max_length=100)
    storetype: str | None = Field(default=None, min_length=1, max_length=20)
    address: str | None = Field(default=None, min_length=1, max_length=255)
    minimumorderamount: Decimal | None = Field(
        default=None, ge=0, max_digits=10, decimal_places=2
    )
    latitude: Decimal | None = Field(
        default=None, ge=Decimal("-90"), le=Decimal("90"),
        max_digits=9, decimal_places=6,
    )
    longitude: Decimal | None = Field(
        default=None, ge=Decimal("-180"), le=Decimal("180"),
        max_digits=9, decimal_places=6,
    )

    @model_validator(mode="after")
    def coordinates_are_updated_as_a_pair(self):
        return _validate_coordinate_pair(self, partial=True)


class Store(StoreCreate):
    """Full store record returned to the frontend."""
    storeid: int = Field(gt=0)

class StoreTagCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enterprisename: str = Field(min_length=1, max_length=100)
    @field_validator("enterprisename", mode="before")
    @classmethod
    def clean_tag_name(cls, value):
        if not isinstance(value, str):
            raise ValueError("Tag name must be text")
        value = re.sub(r"^[\s#]+", "", value)
        return " ".join(value.split())


class StoreTag(BaseModel):
    storeid: int = Field(gt=0)
    enterprisename: str
    active_cart_count: int = Field(default=0, ge=0)