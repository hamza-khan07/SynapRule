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
    MAX_UPLOAD_BYTES: int = Field(default=50 * 1024 * 1024, gt=0)

    @field_validator("EMBEDDING_MODEL")
    @classmethod
    def validate_embedding_model(cls, value: str) -> str:
        """Ensure a non-empty model identifier is configured."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("EMBEDDING_MODEL must not be empty")
        return cleaned


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()


settings = get_settings()
