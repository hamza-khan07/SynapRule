from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check AI service liveness and embedding configuration",
)
def read_health(current_settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Return service status along with active embedding model settings."""
    return HealthResponse(
        status="ok",
        service=current_settings.SERVICE_NAME,
        version=current_settings.APP_VERSION,
        embedding_model=current_settings.EMBEDDING_MODEL,
        embedding_dim=current_settings.EMBEDDING_DIM,
    )
