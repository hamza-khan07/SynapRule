import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

POLICY_PACKS_DIR = Path(__file__).parent / "fixtures" / "policy-packs"

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_MIME = "application/pdf"

DEMO_BANK_SECTIONS = [
    "1.1",
    "1.2",
    "2.1",
    "2.1.1",
    "2.2",
    "2.2.1",
    "3.1",
    "3.1.1",
    "3.2",
    "4.1",
    "4.1.1",
    "4.2",
    "5.1",
    "5.1.1",
    "5.2",
    "6.1",
    "6.2",
]

DEMO_LAW_FIRM_SECTIONS = [
    "1.1",
    "1.2",
    "2.1",
    "2.1.1",
    "2.2",
    "3.1",
    "3.1.1",
    "3.2",
    "4.1",
    "4.1.1",
    "4.2",
    "4.2.1",
    "5.1",
    "5.2",
    "5.3",
    "6.1",
    "6.2",
]

REAL_PII_PATTERNS = {
    "cnic": re.compile(r"\b\d{5}-\d{7}-\d\b"),
    "pk_iban": re.compile(r"\bPK\d{2}[A-Z]{4}\d{16}\b"),
    "pk_phone": re.compile(r"\+92[-\s]?\d{3}[-\s]?\d{7}\b"),
    "card_number": re.compile(r"\b(?:\d{4}[-\s]?){3}\d{4}\b"),
}


def _parse_fixture(rel_path: str, mime: str) -> dict:
    fixture = POLICY_PACKS_DIR / rel_path
    assert fixture.exists(), f"Missing policy pack fixture: {fixture}"
    with TestClient(app) as client:
        response = client.post(
            "/parse",
            files={"file": (fixture.name, fixture.read_bytes(), mime)},
        )
    assert response.status_code == 200, response.text
    return response.json()


def _normalize_clauses(payload: dict) -> list[tuple[str, str, str, int]]:
    return [(c["section_no"], c["heading"], c["body"], c["order"]) for c in payload["clauses"]]


@pytest.mark.parametrize(
    ("pack_slug", "stem", "expected_sections", "min_pdf_pages", "required_terms"),
    [
        (
            "demo-bank",
            "demo-bank-aml-kyc-policy",
            DEMO_BANK_SECTIONS,
            2,
            (
                "Demo Bank",
                "SRDS Section 2.2.1",
                "#####-#######-#",
                "PKR 500,000",
                "PKR 2,000,000",
                "Tipping Off",
                "MLRO",
                "authorized human reviewer",
            ),
        ),
        (
            "demo-law-firm",
            "demo-law-firm-conflict-of-interest-policy",
            DEMO_LAW_FIRM_SECTIONS,
            2,
            (
                "Demo Law Firm",
                "SRDS Section 2.2.1",
                "#####-#######-#",
                "Direct Adversity Prohibition",
                "Ethical Wall",
                "unwaivable",
                "7 years",
                "human partners",
            ),
        ),
    ],
)
def test_policy_packs_parse_cleanly_with_docx_pdf_parity(
    pack_slug: str,
    stem: str,
    expected_sections: list[str],
    min_pdf_pages: int,
    required_terms: tuple[str, ...],
) -> None:
    """Both Demo Bank and Demo Law Firm DOCX/PDF packs parse into matching numbered clauses."""
    docx_payload = _parse_fixture(f"{pack_slug}/{stem}.docx", DOCX_MIME)
    pdf_payload = _parse_fixture(f"{pack_slug}/{stem}.pdf", PDF_MIME)

    assert docx_payload["content_type"] == "docx"
    assert pdf_payload["content_type"] == "pdf"
    assert docx_payload["page_count"] >= 1
    assert pdf_payload["page_count"] >= min_pdf_pages

    for payload in (docx_payload, pdf_payload):
        clauses = payload["clauses"]
        assert payload["clause_count"] == len(expected_sections)
        assert [c["section_no"] for c in clauses] == expected_sections
        assert [c["order"] for c in clauses] == list(range(1, len(expected_sections) + 1))
        assert all(c["heading"] for c in clauses)
        assert all(c["body"] for c in clauses)
        assert all("Page 1 of " not in c["body"] for c in clauses)

    assert _normalize_clauses(docx_payload) == _normalize_clauses(pdf_payload)

    combined_text = "\n".join(f"{c['heading']} {c['body']}" for c in pdf_payload["clauses"])
    for term in required_terms:
        assert term in combined_text


@pytest.mark.parametrize(
    ("rel_path", "mime"),
    [
        ("demo-bank/demo-bank-aml-kyc-policy.docx", DOCX_MIME),
        ("demo-bank/demo-bank-aml-kyc-policy.pdf", PDF_MIME),
        (
            "demo-law-firm/demo-law-firm-conflict-of-interest-policy.docx",
            DOCX_MIME,
        ),
        (
            "demo-law-firm/demo-law-firm-conflict-of-interest-policy.pdf",
            PDF_MIME,
        ),
    ],
)
def test_policy_packs_contain_no_real_pii(rel_path: str, mime: str) -> None:
    """Synthetic policy packs must never contain unmasked real PII values (SF-08/SE-05)."""
    payload = _parse_fixture(rel_path, mime)
    full_text = "\n".join(
        f"{c['section_no']} {c['heading']} {c['body']}" for c in payload["clauses"]
    )

    for label, pattern in REAL_PII_PATTERNS.items():
        assert pattern.search(full_text) is None, f"Unexpected {label} match in {rel_path}"
