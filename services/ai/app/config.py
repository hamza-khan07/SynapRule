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
    RERANK_MODEL: str = "BAAI/bge-reranker-v2-m3"
    RERANK_BATCH_SIZE: int = Field(default=16, gt=0, le=128)
    RRF_K: int = Field(default=60, gt=0)
    # PR-06 (3 s p95): bge-reranker-v2-m3 costs ~0.5 s per candidate on CPU, so only the RRF
    # top-5 are re-ranked (docs/EVALUATION.md §4). The pool is never smaller than top_k.
    RERANK_MAX_CANDIDATES: int = Field(default=5, gt=0, le=200)
    RETRIEVE_TOP_K: int = Field(default=5, gt=0, le=50)
    # Tuned on the live golden + out-of-scope sets (docs/EVALUATION.md): raw bge-reranker scores
    # for off-topic text stay <= 0.0003, valid Roman-Urdu queries can score as low as ~0.0009.
    RETRIEVE_SCORE_THRESHOLD: float = Field(default=0.0005, ge=0.0, le=1.0)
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
