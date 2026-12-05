from typing import Literal

from pydantic import BaseModel, Field, field_validator

InputType = Literal["query", "passage"]


class HealthResponse(BaseModel):
    """Health check response schema for GET /health."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    embedding_model: str
    embedding_dim: int


class EmbedRequest(BaseModel):
    """Request payload for POST /embed."""

    texts: list[str] = Field(min_length=1, max_length=256)
    input_type: InputType

    @field_validator("texts")
    @classmethod
    def validate_texts_non_empty(cls, values: list[str]) -> list[str]:
        """Reject blank or whitespace-only text inputs."""
        cleaned: list[str] = []
        for item in values:
            stripped = item.strip()
            if not stripped:
                raise ValueError("Each entry in texts must be non-empty")
            cleaned.append(stripped)
        return cleaned


class EmbedResponse(BaseModel):
    """Response payload returned by POST /embed."""

    embeddings: list[list[float]]
    model: str
    dimension: int
    count: int


# TODO(FR-1.1/FR-1.2/FR-1.4): Add Pydantic models for /parse and /retrieve.
