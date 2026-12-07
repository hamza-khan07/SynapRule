from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the stateless SynapRule AI microservice."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    SERVICE_NAME: str = "synaprule-ai"
    APP_VERSION: str = "0.1.0"
    EMBEDDING_MODEL: str = "intfloat/multilingual-e5-small"
    EMBEDDING_DIM: int = Field(default=384, gt=0)
    EMBEDDING_BATCH_SIZE: int = Field(default=32, gt=0, le=256)
    # ADR-007 update 3: multilingual MiniLM re-ranker meets PR-06 on CPU (p95 ~0.37 s with 5
    # candidates); BAAI/bge-reranker-v2-m3 is more accurate but ~10x slower (docs/EVALUATION.md §5).
    RERANK_MODEL: str = "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"
    RERANK_BATCH_SIZE: int = Field(default=16, gt=0, le=128)
    RRF_K: int = Field(default=60, gt=0)
    # Only the RRF top-5 are re-ranked: more candidates add latency but no recall on the
    # benchmark. The pool is never smaller than top_k.
    RERANK_MAX_CANDIDATES: int = Field(default=5, gt=0, le=200)
    RETRIEVE_TOP_K: int = Field(default=5, gt=0, le=50)
    # Tuned for the default re-ranker on the live golden + out-of-scope sets (docs/EVALUATION.md
    # §5): off-topic scores stay <= 0.035; 0.05 accepts 97% of valid queries. Re-tune whenever
    # RERANK_MODEL changes (bge-reranker-v2-m3 needs about 0.0005).
    RETRIEVE_SCORE_THRESHOLD: float = Field(default=0.05, ge=0.0, le=1.0)
    MAX_UPLOAD_BYTES: int = Field(default=50 * 1024 * 1024, gt=0)

    @field_validator("EMBEDDING_MODEL", "RERANK_MODEL")
    @classmethod
    def validate_model_name(cls, value: str) -> str:
        """Ensure a non-empty model identifier is configured."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Model identifier must not be empty")
        return cleaned


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
