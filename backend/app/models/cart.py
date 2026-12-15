from decimal import Decimal
from typing import Literal
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator, field_validator




CartStatus = Literal["Active", "Closed", "Completed", "Canceled"]
CartTransition = Literal["Closed", "Completed", "Canceled"]


class CartBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, max_length=100)
    storeid: int = Field(gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=100)
    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value):
        return value.strip() if isinstance(value, str) else value
    location: str | None = Field(default=None, max_length=255)
    pickup_latitude: Decimal | None = Field(default=None, ge=Decimal("-90"), le=Decimal("90"), max_digits=9, decimal_places=6)
    pickup_longitude: Decimal | None = Field(default=None, ge=Decimal("-180"), le=Decimal("180"), max_digits=9, decimal_places=6)
    deadline: AwareDatetime
    notes: str | None = Field(default=None, max_length=500)
    minimumamount: Decimal = Field(
        gt=0, max_digits=10, decimal_places=2
    )

    @model_validator(mode="after")
    def pickup_coordinates_are_a_pair(self):
        if (self.pickup_latitude is None) != (self.pickup_longitude is None):
            raise ValueError("Pickup latitude and longitude must both be set or both be null")
        return self
class CartCreate(CartBase):
    title: str = Field(min_length=1, max_length=100)
    owneramount: Decimal = Field(
        gt=0,
        max_digits=10,
        decimal_places=2,
    )
    max_participant_count: int = Field(default=2, ge=2, le=10)
    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value):
        return value.strip() if isinstance(value, str) else value
class CartUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    storeid: int | None = Field(default=None, gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=100)
    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value):
        return value.strip() if isinstance(value, str) else value
    notes: str | None = Field(default=None, max_length=500)
    location: str | None = Field(default=None, max_length=255)
    pickup_latitude: Decimal | None = Field(default=None, ge=Decimal("-90"), le=Decimal("90"), max_digits=9, decimal_places=6)
    pickup_longitude: Decimal | None = Field(default=None, ge=Decimal("-180"), le=Decimal("180"), max_digits=9, decimal_places=6)
    deadline: AwareDatetime | None = None
    status: CartTransition | None = None
    minimumamount: Decimal | None = Field(default=None,gt=0,max_digits=10,decimal_places=2,)
    max_participant_count: int | None = Field(default=None, ge=2, le=10)

    @model_validator(mode="after")
    def pickup_coordinates_are_updated_as_a_pair(self):
        fields = {"pickup_latitude", "pickup_longitude"}
        supplied = self.model_fields_set & fields
        if supplied and supplied != fields:
            raise ValueError("Pickup latitude and longitude must be updated together")
        if (self.pickup_latitude is None) != (self.pickup_longitude is None):
            raise ValueError("Pickup latitude and longitude must both be set or both be null")
        return self

class CartOwnershipTransfer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    new_owner_userid: int = Field(gt=0)

class Cart(CartBase):
    # Database rows may include columns that are outside the API response.
    model_config = ConfigDict(extra="ignore")

    cartid: int
    owneruserid: int
    status: CartStatus = "Active"
    max_cart_participants: int | None = None
    curr_participant_count: int | None = None
    max_participant_count: int | None = None
    max_cart_participants: int | None = None
    created_at: AwareDatetime | None = None
    currentamount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=10, decimal_places=2,)
