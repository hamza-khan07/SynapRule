from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Health check response schema for GET /health."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    embedding_model: str
    embedding_dim: int


# TODO(FR-1.1/FR-1.2/FR-1.3/FR-1.4): Add Pydantic models for /parse, /embed, and /retrieve.
