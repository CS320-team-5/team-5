from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class CartDiscoveryItem(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    cartid: int
    storeid: int
    store_name: str
    store_address: str | None = None
    storetype: str = Field(serialization_alias="store_type")
    owneruserid: int
    owner_name: str
    owner_average_rating: float | None = None
    owner_review_count: int = 0
    participant_count: int = 0
    location: str | None = None
    notes: str | None = None
    pickup_location: str | None = None
    pickup_latitude: Decimal | None = None
    pickup_longitude: Decimal | None = None
    deadline: datetime
    created_at: datetime | None = None
    status: Literal["Active"]
    minimumamount: Decimal
    currentamount: Decimal
    remaining_minimum: Decimal = Field(serialization_alias="remaining_amount")
    distance_km: float | None = None
    match_reasons: list[str] = Field(default_factory=list)
    can_rejoin: bool = False
    membership: Literal["owner", "active", "inactive"] | None = None


class CartDiscoveryResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[CartDiscoveryItem]
    total: int

