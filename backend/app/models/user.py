from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class UserUpdate(BaseModel):
    """Only fields an authenticated user may update."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    location: str | None = Field(default=None, max_length=100)


class UserPublic(BaseModel):
    """Fields deliberately exposed by the public profile API."""

    userid: int
    name: str | None = None


class UserProfile(UserPublic):
    """Authenticated user's own profile, including private location."""

    location: str | None = None


class PublicUserActivity(BaseModel):
    joined: int
    contribution_count: int
    average_contribution: float | None
    hosted: int | None = None
    ended: int | None = None
    completed: int | None = None


class UserCartActivity(BaseModel):
    """Cart fields and only the authenticated user's own participation record."""

    model_config = ConfigDict(extra="forbid")

    cartid: int
    status: Literal["Active", "Closed", "Completed", "Canceled"]
    deadline: AwareDatetime
    owneruserid: int
    storeid: int
    participant_status: Literal["Active", "Inactive"] | None = None
    amountcontributed: Decimal | None = None
    paymentconfirmed: bool | None = None
    joindate: date | None = None
