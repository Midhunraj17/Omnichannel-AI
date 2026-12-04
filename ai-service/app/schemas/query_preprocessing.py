from typing import Literal

from pydantic import BaseModel, Field


QueryType = Literal[
    "question",
    "command",
    "fragment",
    "statement",
]


class QueryPreprocessingRequest(BaseModel):

    query: str = Field(
        min_length=1,
        max_length=5000,
    )


class QueryPreprocessingResponse(BaseModel):

    success: bool = True

    original_query: str

    normalized_query: str

    query_type: QueryType

    tokens: list[str]

    has_negation: bool

    was_modified: bool

    modifications: list[str]

    preprocessing_version: str = "1.0.0"