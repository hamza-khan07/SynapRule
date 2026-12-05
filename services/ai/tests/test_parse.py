from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.services.parser import DocumentLine, split_into_clauses

FIXTURES_DIR = Path(__file__).parent / "fixtures"


def test_parse_docx_fixture_extracts_hierarchical_clauses() -> None:
    """POST /parse extracts 1, 1.2, 3.4.1 clauses from synthetic DOCX in order."""
    docx_bytes = (FIXTURES_DIR / "sample_policy.docx").read_bytes()

    with TestClient(app) as client:
        response = client.post(
            "/parse",
            files={
                "file": (
                    "sample_policy.docx",
                    docx_bytes,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["filename"] == "sample_policy.docx"
    assert payload["content_type"] == "docx"
    assert payload["page_count"] >= 1

    clauses = payload["clauses"]
    assert payload["clause_count"] == len(clauses)
    assert [c["section_no"] for c in clauses] == ["1", "1.2", "3.4.1"]
    assert [c["order"] for c in clauses] == [1, 2, 3]
    assert clauses[0]["heading"] == "Scope"
    assert "onboarding officers" in clauses[0]["body"]
    assert clauses[1]["heading"] == "Customer Identification"
    assert "#####-#######-#" in clauses[1]["body"]
    assert clauses[2]["heading"] == "Cash Deposit Thresholds"
    assert "PKR 500,000" in clauses[2]["body"]
    assert "5 business days" in clauses[2]["body"]


def test_parse_pdf_fixture_extracts_hierarchical_clauses() -> None:
    """POST /parse extracts ordered clauses and strips page footers from synthetic PDF."""
    pdf_bytes = (FIXTURES_DIR / "sample_policy.pdf").read_bytes()

    with TestClient(app) as client:
        response = client.post(
            "/parse",
            files={"file": ("sample_policy.pdf", pdf_bytes, "application/pdf")},
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["filename"] == "sample_policy.pdf"
    assert payload["content_type"] == "pdf"
    assert payload["page_count"] == 2

    clauses = payload["clauses"]
    assert [c["section_no"] for c in clauses] == ["1", "1.2", "3.4.1"]
    assert [c["order"] for c in clauses] == [1, 2, 3]
    assert clauses[0]["heading"] == "Purpose"
    assert "data governance" in clauses[0]["body"]
    assert clauses[1]["heading"] == "Client Confidentiality"
    assert "unmasked CNIC" in clauses[1]["body"]
    assert clauses[2]["heading"] == "Mandatory Officer Review"
    assert "written justification" in clauses[2]["body"]
    assert all("Page 1 of 2" not in c["body"] for c in clauses)


def test_parse_rejects_unsupported_file_types() -> None:
    """POST /parse rejects .txt and other non-PDF/DOCX uploads with HTTP 415."""
    txt_bytes = (FIXTURES_DIR / "invalid_sample.txt").read_bytes()

    with TestClient(app) as client:
        res_txt = client.post(
            "/parse",
            files={"file": ("invalid_sample.txt", txt_bytes, "text/plain")},
        )
        res_doc = client.post(
            "/parse",
            files={"file": ("legacy_policy.doc", b"legacy binary", "application/msword")},
        )

    assert res_txt.status_code == 415
    assert "Only PDF (.pdf) and DOCX (.docx) files are accepted" in res_txt.json()["detail"]
    assert res_doc.status_code == 415
    assert "'.doc'" in res_doc.json()["detail"]


def test_parse_rejects_spoofed_or_corrupt_files_and_empty_uploads() -> None:
    """POST /parse rejects corrupt/spoofed extensions and 0-byte uploads with HTTP 422."""
    with TestClient(app) as client:
        spoof_pdf = client.post(
            "/parse",
            files={"file": ("spoof.pdf", b"plain text masquerading as pdf", "application/pdf")},
        )
        spoof_docx = client.post(
            "/parse",
            files={
                "file": (
                    "spoof.docx",
                    b"not a zip archive",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        empty_pdf = client.post(
            "/parse",
            files={"file": ("empty.pdf", b"", "application/pdf")},
        )

    assert spoof_pdf.status_code == 422
    assert "Invalid PDF" in spoof_pdf.json()["detail"]
    assert spoof_docx.status_code == 422
    assert "Invalid DOCX" in spoof_docx.json()["detail"]
    assert empty_pdf.status_code == 422
    assert "empty" in empty_pdf.json()["detail"].lower()


def test_parse_enforces_50mb_default_and_rejects_oversized_upload() -> None:
    """Default limit is 50 MB and oversized uploads return HTTP 413."""
    assert Settings(_env_file=None).MAX_UPLOAD_BYTES == 50 * 1024 * 1024

    small_limit_settings = Settings(_env_file=None, MAX_UPLOAD_BYTES=1024)
    app.dependency_overrides[get_settings] = lambda: small_limit_settings
    try:
        oversized = b"%PDF-1.4\n" + (b"A" * 2048)
        with TestClient(app) as client:
            response = client.post(
                "/parse",
                files={"file": ("too_large.pdf", oversized, "application/pdf")},
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 413
    assert "maximum allowed size" in response.json()["detail"]


def test_split_into_clauses_handles_mixed_numbering_and_guards_numbers() -> None:
    """Parser preserves 1 / 1.2 / 3.4.1 / Section X.Y and avoids sentence-number splits."""
    lines = [
        DocumentLine(text="1. Governance Scope", is_heading=False),
        DocumentLine(text="All branches comply with 2026 compliance updates.", is_heading=False),
        DocumentLine(text="24 hours are granted to acknowledge changes.", is_heading=False),
        DocumentLine(text="Section 1.2 Record Retention", is_heading=True),
        DocumentLine(text="Logs remain immutable in the ledger.", is_heading=False),
        DocumentLine(text="3 Controls", is_heading=True),
        DocumentLine(
            text="3.4.1 Daily Checks: Staff run validation before submit.",
            is_heading=False,
        ),
    ]

    clauses = split_into_clauses(lines)

    assert [c.section_no for c in clauses] == ["1", "1.2", "3.4.1"]
    assert [c.order for c in clauses] == [1, 2, 3]
    assert "24 hours" in clauses[0].body
    assert clauses[1].heading == "Record Retention"
    assert clauses[2].heading == "Daily Checks"
    assert clauses[2].body == "Staff run validation before submit."
