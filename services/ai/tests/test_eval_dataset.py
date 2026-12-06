import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVICE_ROOT.parents[1]
EVAL_DIR = SERVICE_ROOT / "eval"

URDU_SCRIPT_RE = re.compile(r"[\u0600-\u06FF]")
LATIN_LETTER_RE = re.compile(r"[A-Za-z]")
REAL_PII_PATTERNS = {
    "cnic": re.compile(r"\b\d{5}-\d{7}-\d\b"),
    "pk_iban": re.compile(r"\bPK\d{2}[A-Z]{4}\d{16}\b"),
    "pk_phone": re.compile(r"\+92[-\s]?\d{3}[-\s]?\d{7}\b"),
    "card_number": re.compile(r"\b(?:\d{4}[-\s]?){3}\d{4}\b"),
}


def _load_parsed_section_nos(pdf_rel_from_repo: str) -> set[str]:
    pdf_path = REPO_ROOT / pdf_rel_from_repo
    assert pdf_path.exists(), f"Missing policy pack document: {pdf_path}"
    with TestClient(app) as client:
        response = client.post(
            "/parse",
            files={"file": (pdf_path.name, pdf_path.read_bytes(), "application/pdf")},
        )
    assert response.status_code == 200, response.text
    return {clause["section_no"] for clause in response.json()["clauses"]}


@pytest.mark.parametrize(
    ("eval_filename", "expected_pack", "expected_prefix"),
    [
        ("demo-bank-golden-queries.json", "demo-bank", "DB-Q"),
        ("demo-law-firm-golden-queries.json", "demo-law-firm", "DL-Q"),
    ],
)
def test_golden_query_dataset_structure_and_clause_coverage(
    eval_filename: str,
    expected_pack: str,
    expected_prefix: str,
) -> None:
    """Golden queries have 30 trilingual items mapped 100% to valid parsed clauses."""
    eval_path = EVAL_DIR / eval_filename
    assert eval_path.exists(), f"Missing golden query file: {eval_path}"

    data = json.loads(eval_path.read_text(encoding="utf-8"))
    assert data["policy_pack"] == expected_pack
    queries = data["queries"]
    assert data["query_count"] == len(queries) == 30

    pdf_rel = next(path for path in data["source_documents"] if path.endswith(".pdf"))
    for src_rel in data["source_documents"]:
        assert (REPO_ROOT / src_rel).exists(), f"Missing source document: {src_rel}"

    valid_sections = _load_parsed_section_nos(pdf_rel)
    covered_sections: set[str] = set()
    seen_ids: set[str] = set()

    for item in queries:
        qid = item["id"]
        assert qid.startswith(expected_prefix)
        assert qid not in seen_ids
        seen_ids.add(qid)

        qmap = item["queries"]
        assert set(qmap.keys()) == {"en", "ur", "roman_ur"}
        assert qmap["en"].strip() and LATIN_LETTER_RE.search(qmap["en"])
        assert qmap["ur"].strip() and URDU_SCRIPT_RE.search(qmap["ur"])
        assert qmap["roman_ur"].strip() and LATIN_LETTER_RE.search(qmap["roman_ur"])
        assert not URDU_SCRIPT_RE.search(qmap["roman_ur"])

        expected_sections = item["expected_section_nos"]
        assert expected_sections, f"{qid} has empty expected_section_nos"
        assert len(expected_sections) == len(set(expected_sections))
        for sec_no in expected_sections:
            assert sec_no in valid_sections, f"{qid} maps to unknown clause {sec_no}"
            covered_sections.add(sec_no)

        combined = f"{qmap['en']} {qmap['ur']} {qmap['roman_ur']}"
        for label, pattern in REAL_PII_PATTERNS.items():
            assert pattern.search(combined) is None, f"Unexpected {label} in {qid}"

    assert covered_sections == valid_sections, (
        f"Uncovered clauses in {eval_filename}: {sorted(valid_sections - covered_sections)}"
    )
