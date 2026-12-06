from fastapi import FastAPI

from app.config import get_settings
from app.routers.embed import router as embed_router
from app.routers.health import router as health_router
from app.routers.parse import router as parse_router
from app.routers.retrieve import router as retrieve_router


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    cfg = get_settings()
    application = FastAPI(
        title="SynapRule AI Service",
        version=cfg.APP_VERSION,
        description="Stateless CPU microservice for parsing, embeddings, and hybrid retrieval.",
    )
    application.include_router(health_router)
    application.include_router(embed_router)
    application.include_router(parse_router)
    application.include_router(retrieve_router)
    return application


app = create_app()
