
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime 


class ProfileReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    rating: int = Field(strict=True, ge=1, le=5)
    commentbody: str | None = Field(default=None, max_length=300)


class PublicReview(BaseModel):
    reviewid: int
    author_name: str
    rating: int = Field(ge=1, le=5)
    commentbody: str | None = None


class PublicReviewPage(BaseModel):
    reviews: list[PublicReview]
    has_next: bool


class ReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    targetuserid: int = Field(gt=0)
    authoruserid: int = Field(gt=0)
    rating: int
    commentbody: str | None = None
    timeStamp: datetime | None = None
	

class ReviewUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int | None = None
    commentbody: str | None = None


class ReviewResponse(BaseModel):
    reviewid: int
    targetuserid: int
    authoruserid: int
    rating: int
    commentbody: str | None = None
    timeStamp: datetime
