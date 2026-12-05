import math
import sys
from types import ModuleType

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import embeddings
from app.services.embeddings import (
    EmbeddingService,
    get_embedding_service,
    reset_embedding_service,
)


class FakeSentenceTransformer:
    """In-memory test double mimicking SentenceTransformer.encode."""

    def __init__(self, dim: int = 384, scale: float = 5.0) -> None:
        self.dim = dim
        self.scale = scale
        self.calls: list[dict[str, object]] = []

    def encode(
        self,
        sentences: list[str],
        *,
        batch_size: int = 32,
        normalize_embeddings: bool = True,
        show_progress_bar: bool = False,
    ) -> list[list[float]]:
        self.calls.append(
            {
                "sentences": list(sentences),
                "batch_size": batch_size,
                "normalize_embeddings": normalize_embeddings,
                "show_progress_bar": show_progress_bar,
            }
        )
        # Return intentionally unnormalized vectors so service L2 normalization is also tested.
        return [
            [self.scale + float(idx % 3)] + [0.0] * (self.dim - 1)
            for idx, _ in enumerate(sentences)
        ]


def test_embedding_service_lazy_loads_and_reuses_singleton_model() -> None:
    """Model loader must not run until first embed call and then reuse the model."""
    fake_model = FakeSentenceTransformer()
    loader_calls: list[tuple[str, str]] = []

    def fake_loader(model_name: str, device: str) -> FakeSentenceTransformer:
        loader_calls.append((model_name, device))
        return fake_model

    service = EmbeddingService(
        model_name="intfloat/multilingual-e5-small",
        expected_dim=384,
        batch_size=32,
        device="cpu",
        model_loader=fake_loader,
    )

    assert loader_calls == []

    first = service.embed_texts(["Customer CNIC verification rule"], input_type="passage")
    second = service.embed_texts(["CNIC rule kya hai?"], input_type="query")

    assert loader_calls == [("intfloat/multilingual-e5-small", "cpu")]
    assert len(first) == 1
    assert len(second) == 1
    assert fake_model.calls[0]["sentences"] == ["passage: Customer CNIC verification rule"]
    assert fake_model.calls[1]["sentences"] == ["query: CNIC rule kya hai?"]


def test_embedding_service_batches_and_normalizes_384_dim_vectors() -> None:
    """embed_texts splits into batches and outputs unit-normalized 384-dim vectors."""
    fake_model = FakeSentenceTransformer(dim=384, scale=4.0)
    service = EmbeddingService(
        model_name="intfloat/multilingual-e5-small",
        expected_dim=384,
        batch_size=2,
        device="cpu",
        model_loader=lambda _m, _d: fake_model,
    )

    inputs = ["clause one", "clause two", "clause three", "clause four", "clause five"]
    vectors = service.embed_texts(inputs, input_type="passage")

    assert len(vectors) == 5
    assert [len(call["sentences"]) for call in fake_model.calls] == [2, 2, 1]
    assert all(call["normalize_embeddings"] is True for call in fake_model.calls)

    for vec in vectors:
        assert len(vec) == 384
        magnitude = math.sqrt(sum(v * v for v in vec))
        assert math.isclose(magnitude, 1.0, rel_tol=1e-6, abs_tol=1e-6)


def test_embedding_service_rejects_wrong_vector_dimension() -> None:
    """Service raises ValueError if underlying model produces mismatched dimension."""
    bad_model = FakeSentenceTransformer(dim=768)
    service = EmbeddingService(
        model_name="wrong-model",
        expected_dim=384,
        model_loader=lambda _m, _d: bad_model,
    )

    with pytest.raises(ValueError, match="Expected 384-dim embedding vector"):
        service.embed_texts(["sample clause"], input_type="passage")


def test_default_loader_uses_cpu_and_singleton_caches_service(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Process-wide singleton passes CPU + configured E5 model to SentenceTransformer."""
    constructed: list[tuple[str, str]] = []
    fake_model = FakeSentenceTransformer()

    class StubSentenceTransformer:
        def __init__(self, model_name: str, device: str = "cpu") -> None:
            constructed.append((model_name, device))

        def encode(
            self,
            sentences: list[str],
            *,
            batch_size: int = 32,
            normalize_embeddings: bool = True,
            show_progress_bar: bool = False,
        ) -> list[list[float]]:
            return fake_model.encode(
                sentences,
                batch_size=batch_size,
                normalize_embeddings=normalize_embeddings,
                show_progress_bar=show_progress_bar,
            )

    fake_pkg = ModuleType("sentence_transformers")
    fake_pkg.SentenceTransformer = StubSentenceTransformer  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "sentence_transformers", fake_pkg)

    reset_embedding_service()
    try:
        svc_a = get_embedding_service()
        svc_b = get_embedding_service()
        assert svc_a is svc_b
        assert constructed == []

        out = svc_a.embed_texts(["  Section 4.1 threshold  "], input_type="query")
        assert len(out) == 1
        assert constructed == [("intfloat/multilingual-e5-small", "cpu")]
        assert fake_model.calls[0]["sentences"] == ["query: Section 4.1 threshold"]
    finally:
        reset_embedding_service()


def test_post_embed_endpoint_query_and_passage() -> None:
    """POST /embed enforces prefixes, returns 384-dim normalized vectors and metadata."""
    fake_model = FakeSentenceTransformer(dim=384)
    mocked_service = EmbeddingService(
        model_name="intfloat/multilingual-e5-small",
        expected_dim=384,
        batch_size=2,
        device="cpu",
        model_loader=lambda _m, _d: fake_model,
    )
    app.dependency_overrides[get_embedding_service] = lambda: mocked_service
    try:
        with TestClient(app) as client:
            res_query = client.post(
                "/embed",
                json={
                    "texts": ["Kya cash deposit limit 500,000 hai?"],
                    "input_type": "query",
                },
            )
            res_passage = client.post(
                "/embed",
                json={
                    "texts": ["Clause 2.1: Daily cash limit", "Clause 2.2: CNIC check"],
                    "input_type": "passage",
                },
            )
    finally:
        app.dependency_overrides.clear()

    assert res_query.status_code == 200
    body_q = res_query.json()
    assert body_q["model"] == "intfloat/multilingual-e5-small"
    assert body_q["dimension"] == 384
    assert body_q["count"] == 1
    assert len(body_q["embeddings"]) == 1
    assert len(body_q["embeddings"][0]) == 384
    assert fake_model.calls[0]["sentences"] == ["query: Kya cash deposit limit 500,000 hai?"]

    assert res_passage.status_code == 200
    body_p = res_passage.json()
    assert body_p["count"] == 2
    assert fake_model.calls[1]["sentences"] == [
        "passage: Clause 2.1: Daily cash limit",
        "passage: Clause 2.2: CNIC check",
    ]


def test_post_embed_validates_payload_constraints() -> None:
    """POST /embed returns 422 for invalid input_type, empty list, or blank text."""
    mocked_service = EmbeddingService(
        model_name="intfloat/multilingual-e5-small",
        expected_dim=384,
        model_loader=lambda _m, _d: FakeSentenceTransformer(),
    )
    app.dependency_overrides[get_embedding_service] = lambda: mocked_service
    try:
        with TestClient(app) as client:
            bad_type = client.post("/embed", json={"texts": ["hello"], "input_type": "invalid"})
            empty_list = client.post("/embed", json={"texts": [], "input_type": "query"})
            blank_text = client.post("/embed", json={"texts": ["   "], "input_type": "passage"})
    finally:
        app.dependency_overrides.clear()

    assert bad_type.status_code == 422
    assert empty_list.status_code == 422
    assert blank_text.status_code == 422
    assert embeddings.INPUT_PREFIXES == {"query": "query: ", "passage": "passage: "}
