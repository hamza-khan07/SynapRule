import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings, get_settings
from app.main import app


def test_health_returns_ok_with_default_embedding_config() -> None:
    """GET /health returns 200 OK and default 384-dim e5-small settings."""
    with TestClient(app) as client:
        response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "synaprule-ai",
        "version": "0.1.0",
        "embedding_model": "intfloat/multilingual-e5-small",
        "embedding_dim": 384,
        "rerank_model": "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1",
        "retrieve_score_threshold": 0.05,
    }


def test_health_reflects_custom_settings_override(monkeypatch: pytest.MonkeyPatch) -> None:
    """Settings read env overrides and flow cleanly into GET /health."""
    monkeypatch.setenv("EMBEDDING_MODEL", "custom/e5-test")
    monkeypatch.setenv("EMBEDDING_DIM", "384")
    monkeypatch.setenv("RERANK_MODEL", "custom/reranker-test")
    monkeypatch.setenv("RETRIEVE_SCORE_THRESHOLD", "0.35")
    custom = Settings(_env_file=None)
    app.dependency_overrides[get_settings] = lambda: custom
    try:
        with TestClient(app) as client:
            response = client.get("/health")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["embedding_model"] == "custom/e5-test"
    assert body["embedding_dim"] == 384
    assert body["rerank_model"] == "custom/reranker-test"
    assert body["retrieve_score_threshold"] == 0.35


def test_settings_rejects_invalid_embedding_config() -> None:
    """Settings validate positive EMBEDDING_DIM and non-empty EMBEDDING_MODEL."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, EMBEDDING_DIM=0)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, EMBEDDING_MODEL="   ")
