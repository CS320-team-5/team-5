from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    targetuserid: int = Field(gt=0, strict=True)
    rating: int = Field(ge=1, le=5, strict=True)
    commentbody: str | None = Field(default=None, max_length=300)

    @field_validator("commentbody")
    @classmethod
    def normalize_comment(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class ReviewUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int = Field(default=None, ge=1, le=5, strict=True)
    commentbody: str | None = Field(default=None, max_length=300)

    @field_validator("commentbody")
    @classmethod
    def normalize_comment(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class ReviewResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    reviewid: int
    targetuserid: int
    authoruserid: int
    rating: int
    commentbody: str | None = None
    created_at: datetime
    updated_at: datetime
