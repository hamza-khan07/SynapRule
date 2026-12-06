from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

InputType = Literal["query", "passage"]
DocumentKind = Literal["pdf", "docx"]


class HealthResponse(BaseModel):
    """Health check response schema for GET /health."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    embedding_model: str
    embedding_dim: int
    rerank_model: str
    retrieve_score_threshold: float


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


class ParsedClause(BaseModel):
    """Single clause-level chunk extracted from an uploaded policy document."""

    section_no: str
    heading: str
    body: str
    order: int = Field(ge=1)


class ParseResponse(BaseModel):
    """Response payload returned by POST /parse."""

    filename: str
    content_type: DocumentKind
    page_count: int = Field(ge=1)
    clause_count: int = Field(ge=0)
    clauses: list[ParsedClause]


class RetrieveCandidate(BaseModel):
    """Candidate clause from PostgreSQL keyword and/or vector search with rank(s)."""

    clause_id: str
    section_no: str = ""
    heading: str = ""
    body: str
    keyword_rank: int | None = Field(default=None, ge=1)
    vector_rank: int | None = Field(default=None, ge=1)

    @field_validator("clause_id", "body")
    @classmethod
    def validate_required_text(cls, value: str) -> str:
        """Reject empty or whitespace-only clause identifiers and bodies."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be blank")
        return cleaned

    @field_validator("section_no", "heading")
    @classmethod
    def normalize_optional_text(cls, value: str) -> str:
        """Trim surrounding whitespace on optional citation fields."""
        return value.strip()

    @model_validator(mode="after")
    def validate_at_least_one_rank(self) -> "RetrieveCandidate":
        """Ensure each candidate has at least one keyword or vector search rank."""
        if self.keyword_rank is None and self.vector_rank is None:
            raise ValueError("Each candidate must specify keyword_rank, vector_rank, or both")
        return self


class RetrieveRequest(BaseModel):
    """Request payload for POST /retrieve."""

    query: str
    candidates: list[RetrieveCandidate] = Field(default_factory=list, max_length=500)
    top_k: int | None = Field(default=None, ge=1, le=50)
    score_threshold: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("query")
    @classmethod
    def validate_query_non_empty(cls, value: str) -> str:
        """Reject empty or whitespace-only queries."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("query must not be empty")
        return cleaned


class RetrievedClause(BaseModel):
    """Fused and cross-encoder re-ranked clause item returned by POST /retrieve."""

    clause_id: str
    section_no: str
    heading: str
    body: str
    score: float = Field(ge=0.0, le=1.0)
    rrf_score: float = Field(gt=0.0)
    keyword_rank: int | None = Field(default=None, ge=1)
    vector_rank: int | None = Field(default=None, ge=1)
    rank: int = Field(ge=1)


class RetrieveResponse(BaseModel):
    """Response payload returned by POST /retrieve (FR-1.4, FR-5.7)."""

    query: str
    results: list[RetrievedClause]
    count: int = Field(ge=0)
    top_k: int = Field(ge=1)
    in_scope: bool
    best_score: float = Field(ge=0.0, le=1.0)
    threshold: float = Field(ge=0.0, le=1.0)
    model: str
