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


def _docx_bytes(build) -> bytes:  # type: ignore[no-untyped-def]
    """Build a DOCX in memory with python-docx and return its bytes."""
    import io

    import docx

    document = docx.Document()
    build(document)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def test_parse_docx_table_rows_become_clause_body_lines_in_document_order() -> None:
    """CT_Tbl branch: table rows join non-empty cells with ' | ', skip empty rows, keep order."""

    def build(document) -> None:  # type: ignore[no-untyped-def]
        document.add_heading("4 Transaction Limits", level=1)
        document.add_paragraph("4.1 Cash Thresholds: The following limits apply per day.")
        table = document.add_table(rows=4, cols=3)
        rows = [
            ("Transaction", "Limit", "Approval"),
            ("Cash deposit", "PKR 500,000", "Branch manager"),
            ("", "", ""),
            ("Wire transfer", "", "Compliance officer"),
        ]
        for row, values in zip(table.rows, rows, strict=True):
            for cell, value in zip(row.cells, values, strict=True):
                cell.text = value
        document.add_paragraph("4.2 Records: Keep the deposit slip for 10 years.")

    with TestClient(app) as client:
        response = client.post(
            "/parse",
            files={
                "file": (
                    "limits.docx",
                    _docx_bytes(build),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )

    assert response.status_code == 200, response.text
    clauses = {c["section_no"]: c for c in response.json()["clauses"]}
    assert list(clauses) == ["4.1", "4.2"]
    body = clauses["4.1"]["body"]
    assert body == (
        "The following limits apply per day. "
        "Transaction | Limit | Approval "
        "Cash deposit | PKR 500,000 | Branch manager "
        "Wire transfer | Compliance officer"
    )
    assert clauses["4.2"]["body"] == "Keep the deposit slip for 10 years."


def test_parse_docx_normalizes_tabs_nbsp_and_soft_line_breaks() -> None:
    """Runs of tabs/spaces/NBSP collapse to one space; soft breaks split into separate lines."""

    def build(document) -> None:  # type: ignore[no-untyped-def]
        document.add_paragraph("1\tScope")
        para = document.add_paragraph("This policy   applies\tto all")
        para.add_run().add_break()
        para.add_run("branch   staff.   ")
        document.add_paragraph("   ")
        document.add_paragraph("2 Training — Staff complete AML training yearly.")

    clauses = split_into_clauses(
        [DocumentLine(text=t) for t in ("1 Scope", "This policy applies to all", "branch staff.")]
    )
    assert clauses[0].body == "This policy applies to all branch staff."

    with TestClient(app) as client:
        response = client.post("/parse", files={"file": ("ws.docx", _docx_bytes(build), "")})

    assert response.status_code == 200, response.text
    parsed = response.json()["clauses"]
    assert [(c["section_no"], c["heading"]) for c in parsed] == [
        ("1", "Scope"),
        ("2", "Training"),
    ]
    assert parsed[0]["body"] == "This policy applies to all branch staff."
    assert parsed[1]["body"] == "Staff complete AML training yearly."


def test_parse_pdf_two_column_layout_keeps_clauses_separate_and_ordered() -> None:
    """Text placed in left then right column parses into distinct, ordered clauses."""
    import fitz

    with fitz.open() as pdf:
        page = pdf.new_page(width=595, height=842)
        left = fitz.Rect(40, 60, 280, 400)
        right = fitz.Rect(315, 60, 555, 400)
        page.insert_textbox(
            left,
            "1 Scope\nThis policy covers all branches.\n\n"
            "2 Onboarding\nVerify the CNIC before opening an account.",
            fontsize=10,
        )
        page.insert_textbox(
            right,
            "3 Monitoring\nReview alerts within 2 business days.\n\n"
            "4 Reporting\nFile an STR with the FMU when suspicion remains.",
            fontsize=10,
        )
        page.insert_text((280, 820), "Page 1 of 1", fontsize=8)
        data = pdf.tobytes()

    with TestClient(app) as client:
        response = client.post("/parse", files={"file": ("columns.pdf", data, "application/pdf")})

    assert response.status_code == 200, response.text
    parsed = response.json()["clauses"]
    assert [c["section_no"] for c in parsed] == ["1", "2", "3", "4"]
    assert [c["heading"] for c in parsed] == ["Scope", "Onboarding", "Monitoring", "Reporting"]
    assert parsed[2]["body"] == "Review alerts within 2 business days."
    assert all("Page 1" not in c["body"] for c in parsed)
