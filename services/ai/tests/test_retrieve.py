import math
import sys
from types import ModuleType

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.schemas import RetrieveCandidate
from app.services.retriever import (
    RetrievalService,
    get_retrieval_service,
    reciprocal_rank_fusion,
    reset_retrieval_service,
)


class FakeCrossEncoder:
    """In-memory test double mimicking SentenceTransformers CrossEncoder.predict."""

    def __init__(self, score_by_substring: dict[str, float], default: float = 0.1) -> None:
        self.score_by_substring = score_by_substring
        self.default = default
        self.calls: list[dict[str, object]] = []

    def predict(
        self,
        sentences: list[tuple[str, str]],
        *,
        batch_size: int = 16,
        show_progress_bar: bool = False,
    ) -> list[float]:
        self.calls.append(
            {
                "sentences": list(sentences),
                "batch_size": batch_size,
                "show_progress_bar": show_progress_bar,
            }
        )
        scores: list[float] = []
        for _query, passage in sentences:
            matched = self.default
            for needle, score in self.score_by_substring.items():
                if needle in passage:
                    matched = score
                    break
            scores.append(matched)
        return scores


def test_reciprocal_rank_fusion_merges_and_sorts_deterministically() -> None:
    """RRF fuses keyword + vector ranks per unique clause_id and favors multi-signal hits."""
    candidates = [
        RetrieveCandidate(
            clause_id="c-kw-only",
            section_no="1.1",
            heading="Scope",
            body="Only ranked #1 by keyword search.",
            keyword_rank=1,
            vector_rank=None,
        ),
        RetrieveCandidate(
            clause_id="c-both",
            section_no="4.1",
            body="Appears via duplicate split rows at rank 2 in each list.",
            keyword_rank=2,
            vector_rank=None,
        ),
        RetrieveCandidate(
            clause_id="c-both",
            section_no="4.1",
            heading="Source of Funds",
            body="Appears via duplicate split rows at rank 2 in each list.",
            keyword_rank=None,
            vector_rank=2,
        ),
        RetrieveCandidate(
            clause_id="c-vec-only",
            section_no="5.1",
            heading="Escalation",
            body="Only ranked #2 by vector search.",
            keyword_rank=None,
            vector_rank=2,
        ),
    ]

    fused = reciprocal_rank_fusion(candidates, k=60)

    assert [item.clause_id for item in fused] == ["c-both", "c-kw-only", "c-vec-only"]
    assert fused[0].keyword_rank == 2
    assert fused[0].vector_rank == 2
    assert fused[0].heading == "Source of Funds"
    assert math.isclose(fused[0].rrf_score, (1.0 / 62.0) + (1.0 / 62.0), rel_tol=1e-9)
    assert math.isclose(fused[1].rrf_score, 1.0 / 61.0, rel_tol=1e-9)
    assert math.isclose(fused[2].rrf_score, 1.0 / 62.0, rel_tol=1e-9)


def test_retrieval_service_lazy_loads_batches_reranks_and_limits_pool() -> None:
    """Service lazily loads model, caps RRF pool sent to CPU reranker, and sorts top-k."""
    fake_model = FakeCrossEncoder(
        {
            "CTR threshold": 0.94,
            "CNIC pattern": 0.62,
            "Retention window": 0.25,
        },
        default=0.10,
    )
    loader_calls: list[tuple[str, str]] = []

    def fake_loader(model_name: str, device: str) -> FakeCrossEncoder:
        loader_calls.append((model_name, device))
        return fake_model

    service = RetrievalService(
        model_name="BAAI/bge-reranker-v2-m3",
        rrf_k=60,
        max_rerank_candidates=3,
        default_top_k=2,
        score_threshold=0.50,
        batch_size=2,
        device="cpu",
        model_loader=fake_loader,
    )
    assert loader_calls == []

    candidates = [
        RetrieveCandidate(
            clause_id="c-ret",
            section_no="6.2",
            heading="Retention",
            body="Retention window is 5 years.",
            keyword_rank=1,
            vector_rank=1,
        ),
        RetrieveCandidate(
            clause_id="c-cnic",
            section_no="2.1",
            heading="KYC",
            body="CNIC pattern must be masked.",
            keyword_rank=2,
            vector_rank=2,
        ),
        RetrieveCandidate(
            clause_id="c-ctr",
            section_no="4.1.1",
            heading="CTR Limit",
            body="CTR threshold is PKR 2,000,000 daily.",
            keyword_rank=4,
            vector_rank=3,
        ),
        RetrieveCandidate(
            clause_id="c-drop",
            section_no="1.1",
            heading="Scope",
            body="Unrelated intro omitted by max_rerank_candidates.",
            keyword_rank=8,
            vector_rank=None,
        ),
    ]

    results, in_scope, best_score, top_k, threshold = service.retrieve(
        query="Daily cash CTR limit kya hai?",
        candidates=candidates,
    )

    assert loader_calls == [("BAAI/bge-reranker-v2-m3", "cpu")]
    assert [len(call["sentences"]) for call in fake_model.calls] == [2, 1]
    assert [r.clause_id for r in results] == ["c-ctr", "c-cnic"]
    assert [r.rank for r in results] == [1, 2]
    assert results[0].score == 0.94
    assert in_scope is True
    assert best_score == 0.94
    assert top_k == 2
    assert threshold == 0.50


def test_default_loader_uses_configured_reranker_on_cpu_singleton(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Process-wide singleton loads the default re-ranker on CPU, no remote code, sigmoid."""
    constructed: list[tuple[str, str, bool]] = []
    activations: list[object] = []
    fake_model = FakeCrossEncoder({"PKR 500,000": 0.88})

    class StubSigmoid:
        pass

    class StubCrossEncoder:
        def __init__(
            self,
            model_name: str,
            device: str = "cpu",
            trust_remote_code: bool = False,
            default_activation_function: object = None,
        ) -> None:
            constructed.append((model_name, device, trust_remote_code))
            activations.append(default_activation_function)

        def predict(
            self,
            sentences: list[tuple[str, str]],
            *,
            batch_size: int = 16,
            show_progress_bar: bool = False,
        ) -> list[float]:
            return fake_model.predict(
                sentences,
                batch_size=batch_size,
                show_progress_bar=show_progress_bar,
            )

    fake_pkg = ModuleType("sentence_transformers")
    fake_pkg.CrossEncoder = StubCrossEncoder  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "sentence_transformers", fake_pkg)
    fake_torch = ModuleType("torch")
    fake_torch.nn = ModuleType("torch.nn")  # type: ignore[attr-defined]
    fake_torch.nn.Sigmoid = StubSigmoid  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "torch", fake_torch)

    reset_retrieval_service()
    try:
        svc_a = get_retrieval_service()
        svc_b = get_retrieval_service()
        assert svc_a is svc_b
        assert constructed == []

        results, in_scope, best_score, _top_k, _threshold = svc_a.retrieve(
            query="Source of funds limit",
            candidates=[
                RetrieveCandidate(
                    clause_id="c-41",
                    section_no="4.1",
                    heading="Source of Funds",
                    body="Deposits at PKR 500,000 require proof.",
                    keyword_rank=1,
                    vector_rank=1,
                )
            ],
        )
        assert len(results) == 1
        assert constructed == [("cross-encoder/mmarco-mMiniLMv2-L12-H384-v1", "cpu", False)]
        assert len(activations) == 1 and isinstance(activations[0], StubSigmoid)
        assert in_scope is True
        assert best_score == 0.88
    finally:
        reset_retrieval_service()


def test_post_retrieve_endpoint_handles_in_scope_out_of_scope_and_empty_candidates() -> None:
    """POST /retrieve returns top-k scored clauses plus FR-5.7 in_scope decision."""
    fake_model = FakeCrossEncoder(
        {
            "Ethical Wall": 0.91,
            "Tipping Off": 0.72,
        },
        default=0.14,
    )
    mocked_service = RetrievalService(
        model_name="BAAI/bge-reranker-v2-m3",
        rrf_k=60,
        max_rerank_candidates=20,
        default_top_k=5,
        score_threshold=0.50,
        batch_size=16,
        device="cpu",
        model_loader=lambda _m, _d: fake_model,
    )
    app.dependency_overrides[get_retrieval_service] = lambda: mocked_service
    try:
        with TestClient(app) as client:
            in_scope_res = client.post(
                "/retrieve",
                json={
                    "query": "Ethical Wall kitne ghanton mein set karni hoti hai?",
                    "top_k": 2,
                    "candidates": [
                        {
                            "clause_id": "c-511",
                            "section_no": "5.1.1",
                            "heading": "Tipping Off",
                            "body": "Tipping Off is strictly prohibited.",
                            "keyword_rank": 1,
                            "vector_rank": 2,
                        },
                        {
                            "clause_id": "c-42",
                            "section_no": "4.2",
                            "heading": "Information Barriers",
                            "body": "Configure an Ethical Wall within 24 hours.",
                            "keyword_rank": 3,
                            "vector_rank": 1,
                        },
                    ],
                },
            )
            out_of_scope_res = client.post(
                "/retrieve",
                json={
                    "query": "What is today's cricket match score?",
                    "candidates": [
                        {
                            "clause_id": "c-other",
                            "section_no": "1.1",
                            "heading": "Scope",
                            "body": "Demo Bank AML/KYC policy governance.",
                            "keyword_rank": 1,
                            "vector_rank": None,
                        }
                    ],
                },
            )
            custom_thresh_res = client.post(
                "/retrieve",
                json={
                    "query": "Tipping Off warning",
                    "score_threshold": 0.80,
                    "candidates": [
                        {
                            "clause_id": "c-511",
                            "section_no": "5.1.1",
                            "heading": "Tipping Off",
                            "body": "Tipping Off is strictly prohibited.",
                            "keyword_rank": 1,
                            "vector_rank": None,
                        }
                    ],
                },
            )
            empty_res = client.post(
                "/retrieve",
                json={"query": "Empty policy pack check", "candidates": []},
            )
    finally:
        app.dependency_overrides.clear()

    assert in_scope_res.status_code == 200
    body_in = in_scope_res.json()
    assert body_in["model"] == "BAAI/bge-reranker-v2-m3"
    assert body_in["in_scope"] is True
    assert body_in["best_score"] == 0.91
    assert body_in["threshold"] == 0.50
    assert body_in["count"] == 2
    assert [r["clause_id"] for r in body_in["results"]] == ["c-42", "c-511"]
    assert [r["rank"] for r in body_in["results"]] == [1, 2]

    assert out_of_scope_res.status_code == 200
    body_out = out_of_scope_res.json()
    assert body_out["in_scope"] is False
    assert body_out["best_score"] == 0.14
    assert body_out["count"] == 1

    assert custom_thresh_res.status_code == 200
    body_custom = custom_thresh_res.json()
    assert body_custom["best_score"] == 0.72
    assert body_custom["threshold"] == 0.80
    assert body_custom["in_scope"] is False

    assert empty_res.status_code == 200
    body_empty = empty_res.json()
    assert body_empty["in_scope"] is False
    assert body_empty["best_score"] == 0.0
    assert body_empty["results"] == []


def test_post_retrieve_validates_payload_and_score_bounds() -> None:
    """POST /retrieve enforces input constraints and rejects out-of-range model scores."""
    assert Settings(_env_file=None).RERANK_MODEL == "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"

    mocked_service = RetrievalService(
        model_name="BAAI/bge-reranker-v2-m3",
        model_loader=lambda _m, _d: FakeCrossEncoder({"bad": 1.8}),
    )
    app.dependency_overrides[get_retrieval_service] = lambda: mocked_service
    try:
        with TestClient(app) as client:
            blank_query = client.post("/retrieve", json={"query": "   ", "candidates": []})
            missing_ranks = client.post(
                "/retrieve",
                json={
                    "query": "KYC rules",
                    "candidates": [{"clause_id": "c1", "body": "Clause text"}],
                },
            )
            bad_threshold = client.post(
                "/retrieve",
                json={"query": "KYC rules", "score_threshold": 1.5, "candidates": []},
            )
            bad_score = client.post(
                "/retrieve",
                json={
                    "query": "KYC rules",
                    "candidates": [{"clause_id": "c1", "body": "bad output", "keyword_rank": 1}],
                },
            )
    finally:
        app.dependency_overrides.clear()

    assert blank_query.status_code == 422
    assert missing_ranks.status_code == 422
    assert bad_threshold.status_code == 422
    assert bad_score.status_code == 500
