"""End-to-end AI pipeline: /parse -> /embed -> /retrieve over the real Policy Pack files.

Models are replaced by deterministic fakes (tests/fakes.py) so this stays CI-fast; the
HTTP contract, prefixes, ranking flow and in_scope decision are exercised for real.
This mirrors what apps/api ingestion (UC-05) and coaching / Ask the Policy (UC-09, UC-12) do.
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.fakes import fake_model_services

PACKS_DIR = Path(__file__).resolve().parent / "fixtures" / "policy-packs"
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PACKS = {
    "demo-bank": PACKS_DIR / "demo-bank" / "demo-bank-aml-kyc-policy",
    "demo-law-firm": PACKS_DIR / "demo-law-firm" / "demo-law-firm-conflict-of-interest-policy",
}


def _parse(client: TestClient, stem: Path, ext: str) -> list[dict]:
    path = stem.with_suffix(f".{ext}")
    mime = "application/pdf" if ext == "pdf" else DOCX_MIME
    response = client.post("/parse", files={"file": (path.name, path.read_bytes(), mime)})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["content_type"] == ext
    assert body["clause_count"] == len(body["clauses"]) > 0
    return body["clauses"]


def _passage(clause: dict) -> str:
    header = " ".join(p for p in (clause["section_no"], clause["heading"]) if p)
    return f"{header}\n{clause['body']}" if header else clause["body"]


def _search_and_retrieve(client: TestClient, clauses: list[dict], vectors: list, query: str):
    """Simulate apps/api: keyword + vector candidates, then POST /retrieve."""
    qvec = client.post("/embed", json={"texts": [query], "input_type": "query"}).json()[
        "embeddings"
    ][0]
    dense = sorted(
        range(len(clauses)),
        key=lambda i: -sum(a * b for a, b in zip(qvec, vectors[i], strict=True)),
    )[:10]
    terms = {t for t in query.lower().split() if len(t) > 3}
    keyword = [i for i, c in enumerate(clauses) if terms & set(c["body"].lower().split())][:10]

    ranks: dict[int, dict[str, int]] = {}
    for pos, i in enumerate(keyword, start=1):
        ranks.setdefault(i, {})["keyword_rank"] = pos
    for pos, i in enumerate(dense, start=1):
        ranks.setdefault(i, {})["vector_rank"] = pos
    candidates = [
        {
            "clause_id": f"clause-{clauses[i]['order']}",
            "section_no": clauses[i]["section_no"],
            "heading": clauses[i]["heading"],
            "body": clauses[i]["body"],
            **r,
        }
        for i, r in ranks.items()
    ]
    response = client.post("/retrieve", json={"query": query, "candidates": candidates})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("pack", sorted(PACKS))
def test_docx_and_pdf_versions_parse_to_identical_clause_structure(pack: str) -> None:
    """Both formats of a pack yield the same ordered section numbers (stable citations)."""
    with TestClient(app) as client:
        docx_sections = [c["section_no"] for c in _parse(client, PACKS[pack], "docx")]
        pdf_sections = [c["section_no"] for c in _parse(client, PACKS[pack], "pdf")]
    assert docx_sections == pdf_sections
    assert all(docx_sections), "every clause should carry a section number"


def test_full_pipeline_cites_correct_clause_and_declines_out_of_scope() -> None:
    """parse -> embed passages -> retrieve: in-scope query cites the right clause, OOS declines."""
    with fake_model_services() as (encoder, reranker), TestClient(app) as client:
        clauses = _parse(client, PACKS["demo-bank"], "docx")

        embed = client.post(
            "/embed",
            json={"texts": [_passage(c) for c in clauses], "input_type": "passage"},
        )
        assert embed.status_code == 200, embed.text
        payload = embed.json()
        assert payload["count"] == len(clauses)
        assert payload["dimension"] == 384
        assert all(len(v) == 384 for v in payload["embeddings"])
        assert all(text.startswith("passage: ") for text in encoder.encoded)

        target = next(c for c in clauses if "CNIC" in c["body"])
        query = "How must staff verify the CNIC of a new customer?"
        result = _search_and_retrieve(client, clauses, payload["embeddings"], query)
        assert encoder.encoded[-1].startswith("query: ")
        assert result["in_scope"] is True
        assert result["count"] == len(result["results"]) <= result["top_k"] == 5
        assert target["section_no"] in [r["section_no"] for r in result["results"]]
        assert [r["rank"] for r in result["results"]] == list(range(1, result["count"] + 1))
        assert reranker.pair_count > 0

        off_topic = _search_and_retrieve(
            client, clauses, payload["embeddings"], "What is the capital of Australia?"
        )
        assert off_topic["in_scope"] is False
        assert off_topic["best_score"] < off_topic["threshold"]
