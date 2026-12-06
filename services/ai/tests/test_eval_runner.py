import json
import math
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from eval.run_retrieval_eval import (
    EVAL_DIR,
    OUT_OF_SCOPE_FILE,
    THRESHOLD_GRID,
    BM25Index,
    dense_rank,
    hit_at_k,
    percentile,
    pick_threshold,
    rebuild_report,
    recall_at_k,
    reciprocal_rank,
    render_markdown,
    resolve_source,
    rrf_rank,
    run_benchmark,
    sweep_thresholds,
    tokenize,
)
from tests.fakes import fake_model_services

URDU_SCRIPT_RE = re.compile(r"[؀-ۿ]")


def test_tokenize_mimics_simple_config_for_english_urdu_and_section_numbers() -> None:
    """Lowercase, no stemming; section numbers and Urdu words survive as tokens."""
    assert tokenize("Verify CNIC under 3.2 — Customers") == [
        "verify",
        "cnic",
        "under",
        "3",
        "2",
        "customers",
    ]
    assert tokenize("شناختی کارڈ کی تصدیق") == ["شناختی", "کارڈ", "کی", "تصدیق"]


def test_bm25_ranks_matching_documents_with_or_semantics() -> None:
    """Any shared term gives a positive score; documents without overlap are dropped."""
    index = BM25Index(
        [
            "Verify the CNIC of every new customer.",
            "Escalate politically exposed persons to senior management.",
            "Cash deposits above PKR 500,000 need source of funds.",
        ]
    )
    assert index.rank("cnic customer onboarding", limit=5) == [0]
    assert index.rank("source of funds for a cash deposit", limit=5)[0] == 2
    assert index.rank("weather forecast", limit=5) == []


def test_dense_and_rrf_ranking_are_deterministic() -> None:
    """Dense ranks by dot product; RRF rewards items found by both modalities."""
    assert dense_rank([1.0, 0.0], [[0.0, 1.0], [1.0, 0.0], [0.6, 0.8]], limit=2) == [1, 2]
    assert rrf_rank([3, 1], [1, 2], k=60) == [1, 3, 2]


def test_ranking_metrics() -> None:
    """Recall is the expected-section fraction; hit/MRR use the first relevant result."""
    ranked = ["2.1", "3.4", "1.2", "6.1", "5.5", "7.7"]
    assert recall_at_k(ranked, ["1.2", "6.1"], 3) == 0.5
    assert recall_at_k(ranked, ["1.2", "6.1"], 5) == 1.0
    assert hit_at_k(ranked, ["9.9"], 5) == 0.0
    assert reciprocal_rank(ranked, ["1.2", "6.1"]) == pytest.approx(1 / 3)
    assert reciprocal_rank(ranked, ["9.9"]) == 0.0
    with pytest.raises(ValueError):
        recall_at_k(ranked, [], 5)
    assert percentile([5, 1, 3, 2, 4], 50) == 3
    assert percentile([], 90) == 0.0


def test_threshold_sweep_picks_middle_of_best_plateau() -> None:
    """Perfect separation between 0.3 and 0.6 yields a threshold inside that gap."""
    rows = sweep_thresholds([0.7, 0.8, 0.9], [0.1, 0.2, 0.25], [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8])
    best = {r["threshold"]: r["balanced_accuracy"] for r in rows}
    assert best[0.3] == best[0.5] == best[0.7] == 1.0
    assert pick_threshold(rows) == 0.5
    assert math.isclose(best[0.2], (1.0 + 1 / 3) / 2)


def test_resolve_source_maps_repo_relative_paths_into_service_root() -> None:
    """Golden files store repo-relative paths; the runner resolves them inside services/ai."""
    path = resolve_source(
        "services/ai/tests/fixtures/policy-packs/demo-bank/demo-bank-aml-kyc-policy.pdf"
    )
    assert path.exists()


def test_out_of_scope_dataset_is_trilingual_and_unique() -> None:
    """FR-5.7 negative set has EN / UR / Roman-Urdu variants with unique ids."""
    data = json.loads((EVAL_DIR / OUT_OF_SCOPE_FILE).read_text(encoding="utf-8"))
    queries = data["queries"]
    assert data["query_count"] == len(queries) >= 10
    assert len({q["id"] for q in queries}) == len(queries)
    for item in queries:
        assert item["id"].startswith("OOS-Q")
        assert set(item["queries"]) == {"en", "ur", "roman_ur"}
        assert URDU_SCRIPT_RE.search(item["queries"]["ur"])
        assert not URDU_SCRIPT_RE.search(item["queries"]["roman_ur"])
        assert "expected_section_nos" not in item


def test_run_benchmark_end_to_end_with_fake_models(tmp_path: Path) -> None:
    """Full runner against the real FastAPI app with fake models produces a complete report."""
    with fake_model_services(), TestClient(app) as client:
        report = run_benchmark(client, limit=3, log=lambda *_: None)

    assert report["query_counts"] == {"golden": 2 * 3 * 3, "out_of_scope": 2 * 3 * 3}
    english = report["summary"]["all"]["rerank"]["en"]
    assert 0.0 < english["recall@5"] <= 1.0
    assert set(report["summary"]) == {"all", "demo-bank", "demo-law-firm"}
    assert report["scope"]["configured_threshold"] == 0.0005
    assert 0.0 < report["scope"]["recommended_threshold"] < 1.0
    assert len(report["scope"]["sweep"]) == len(THRESHOLD_GRID)

    rebuilt = rebuild_report(report, threshold=0.2)
    assert rebuilt["scope"]["configured_threshold"] == 0.2
    assert rebuilt["summary"] == report["summary"]
    assert rebuilt["latency_ms"] == report["latency_ms"]

    markdown = render_markdown(report)
    assert "PR-07 check" in markdown and "FR-5.7 scope threshold" in markdown
    (tmp_path / "report.json").write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
