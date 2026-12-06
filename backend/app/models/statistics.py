from pydantic import BaseModel, ConfigDict, Field


class StatisticsUserResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: int = Field(gt=0)
    # These amounts are recorded intended contributions, not verified payments.
    total_contributions: float = Field(ge=0)
    average_contribution: float | None = Field(default=None, ge=0)
    average_rating: float | None = Field(default=None, ge=1, le=5)
    reviews_received: int = Field(default=0, ge=0)
    carts_participated: int = Field(default=0, ge=0)
    completed_carts: int = Field(default=0, ge=0)


class StatisticsCartResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cart_id: int = Field(gt=0)
    user_id: int = Field(gt=0)
    total_contribution: float = Field(ge=0)


class StatisticsStoreResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    store_id: int = Field(gt=0)
    total_open_carts: int = Field(ge=0)
    # Public aggregate of recorded contributions to visible open carts.
    total_contributions: float = Field(ge=0)


class StatisticsEnterpriseResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enterprise_name: str
    total_locations: int = Field(ge=0)
