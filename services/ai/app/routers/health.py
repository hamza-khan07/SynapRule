from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check AI service liveness and model configuration",
)
def read_health(current_settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Return service status with active embedding and re-ranker settings (no model load)."""
    return HealthResponse(
        status="ok",
        service=current_settings.SERVICE_NAME,
        version=current_settings.APP_VERSION,
        embedding_model=current_settings.EMBEDDING_MODEL,
        embedding_dim=current_settings.EMBEDDING_DIM,
        rerank_model=current_settings.RERANK_MODEL,
        retrieve_score_threshold=current_settings.RETRIEVE_SCORE_THRESHOLD,
    )
