import io
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

import docx
import fitz
from docx.document import Document as DocxDocument
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph

from app.schemas import DocumentKind, ParsedClause

PDF_MIME_TYPES = {"application/pdf"}
DOCX_MIME_TYPES = {
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
GENERIC_MIME_TYPES = {"application/octet-stream", ""}

ALLOWED_EXTENSIONS: dict[str, DocumentKind] = {
    ".pdf": "pdf",
    ".docx": "docx",
}

SECTION_PATTERN = re.compile(
    r"^(?:(?:section|clause|article)\s+)?"
    r"(\d{1,3}(?:\.\d{1,3})*)"
    r"(\.)?"
    r"(?:\s+|(?:\s*[:\-–—]\s+))"
    r"(.+)$",
    re.IGNORECASE,
)
INLINE_TITLE_SPLIT = re.compile(r"^([^.!?]{2,80}?)(?:\s*:\s+|\s+[—–-]\s+)(.+)$")
PAGE_ARTIFACT_PATTERN = re.compile(r"^(?:page\s+\d+(?:\s+of\s+\d+)?|\d+\s*/\s*\d+)$", re.IGNORECASE)
NON_SECTION_UNIT_PREFIXES = (
    "%",
    "attempt",
    "attempts",
    "business day",
    "business days",
    "calendar day",
    "calendar days",
    "day",
    "days",
    "hour",
    "hours",
    "minute",
    "minutes",
    "month",
    "months",
    "percent",
    "pkr",
    "second",
    "seconds",
    "time",
    "times",
    "usd",
    "week",
    "weeks",
    "working day",
    "working days",
    "year",
    "years",
)


class UnsupportedFileTypeError(ValueError):
    """Raised when an uploaded file is neither PDF nor DOCX."""


class FileTooLargeError(ValueError):
    """Raised when an uploaded file exceeds the configured byte limit."""


class InvalidDocumentError(ValueError):
    """Raised when a PDF or DOCX file is empty, corrupt, or has no extractable text."""


@dataclass(frozen=True)
class DocumentLine:
    """Single normalized line extracted from a PDF or DOCX body."""

    text: str
    is_heading: bool = False


def validate_file_type(filename: str | None, content_type: str | None) -> DocumentKind:
    """Determine and validate supported document type (.pdf or .docx) from metadata."""
    clean_name = (filename or "").strip()
    ext = Path(clean_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        label = ext or "unknown"
        raise UnsupportedFileTypeError(
            f"Unsupported file type '{label}'. Only PDF (.pdf) and DOCX (.docx) files are accepted."
        )

    expected_kind = ALLOWED_EXTENSIONS[ext]
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime not in GENERIC_MIME_TYPES:
        allowed_mimes = PDF_MIME_TYPES if expected_kind == "pdf" else DOCX_MIME_TYPES
        if mime not in allowed_mimes:
            raise UnsupportedFileTypeError(
                f"Content-Type '{mime}' does not match expected '{expected_kind}' document."
            )
    return expected_kind


def _clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _extract_pdf_lines(data: bytes) -> tuple[list[DocumentLine], int]:
    """Extract ordered lines and page count from raw PDF bytes using PyMuPDF."""
    if not data.startswith(b"%PDF-"):
        raise InvalidDocumentError("Invalid PDF file: missing %PDF header.")

    try:
        with fitz.open(stream=data, filetype="pdf") as pdf:
            page_count = max(1, pdf.page_count)
            lines: list[DocumentLine] = []
            for page in pdf:
                raw_text = page.get_text("text")
                for raw_line in raw_text.splitlines():
                    cleaned = _clean_text(raw_line)
                    if not cleaned or PAGE_ARTIFACT_PATTERN.match(cleaned):
                        continue
                    lines.append(DocumentLine(text=cleaned, is_heading=False))
    except InvalidDocumentError:
        raise
    except Exception as exc:
        raise InvalidDocumentError(f"Failed to parse PDF document: {exc}") from exc

    return lines, page_count


def _extract_docx_lines(data: bytes) -> tuple[list[DocumentLine], int]:
    """Extract ordered paragraph/table lines from raw DOCX bytes using python-docx."""
    if not zipfile.is_zipfile(io.BytesIO(data)):
        raise InvalidDocumentError("Invalid DOCX file: expected OpenXML archive.")

    try:
        document: DocxDocument = docx.Document(io.BytesIO(data))
        lines: list[DocumentLine] = []
        explicit_breaks = 0

        for child in document.element.body.iterchildren():
            if isinstance(child, CT_P):
                para = Paragraph(child, document)
                if "w:br" in child.xml and 'w:type="page"' in child.xml:
                    explicit_breaks += 1
                style_name = (para.style.name if para.style is not None else "") or ""
                is_heading = style_name.lower().startswith(("heading", "title", "subtitle"))
                for sub_line in para.text.splitlines():
                    cleaned = _clean_text(sub_line)
                    if cleaned:
                        lines.append(DocumentLine(text=cleaned, is_heading=is_heading))
            elif isinstance(child, CT_Tbl):
                table = Table(child, document)
                for row in table.rows:
                    row_cells = [_clean_text(cell.text) for cell in row.cells]
                    non_empty = [cell for cell in row_cells if cell]
                    if non_empty:
                        lines.append(DocumentLine(text=" | ".join(non_empty), is_heading=False))
    except InvalidDocumentError:
        raise
    except Exception as exc:
        raise InvalidDocumentError(f"Failed to parse DOCX document: {exc}") from exc

    page_count = max(1, explicit_breaks + 1)
    return lines, page_count


def _match_section_line(line: DocumentLine) -> tuple[str, str] | None:
    """Detect numbered clause headers like '1 ...', '1.2 ...', or '3.4.1 ...'."""
    match = SECTION_PATTERN.match(line.text)
    if not match:
        return None

    sec_no, dot, rest = match.group(1), match.group(2), match.group(3).strip()
    if not rest:
        return None

    # Guard single numbers ("5 business days", "24 hours") from splitting wrapped sentences.
    if "." not in sec_no:
        lower_rest = rest.lower()
        if any(lower_rest.startswith(unit) for unit in NON_SECTION_UNIT_PREFIXES):
            return None
        starts_explicit = bool(dot) or line.is_heading or line.text[:1].isalpha()
        if not (starts_explicit or rest[0].isupper()):
            return None

    return sec_no, rest


def _split_heading_and_body(rest: str, is_heading: bool) -> tuple[str, str]:
    """Split a matched numbered line into (heading, body)."""
    if is_heading:
        return rest, ""

    sep_match = INLINE_TITLE_SPLIT.match(rest)
    if sep_match:
        left, right = sep_match.group(1).strip(), sep_match.group(2).strip()
        if len(left.split()) <= 10:
            return left, right

    ends_like_sentence = rest.endswith((".", ";", "!", "?"))
    if not ends_like_sentence and len(rest.split()) <= 12 and len(rest) <= 100:
        return rest, ""

    return "", rest


def split_into_clauses(lines: list[DocumentLine]) -> list[ParsedClause]:
    """Split normalized document lines into ordered clause-level chunks."""
    raw_sections: list[tuple[str, str, list[str]]] = []
    cur_sec: str | None = None
    cur_heading = ""
    cur_body: list[str] = []

    def flush_current() -> None:
        nonlocal cur_sec, cur_heading, cur_body
        if cur_sec is not None or cur_heading or cur_body:
            raw_sections.append((cur_sec or "", cur_heading, cur_body))
        cur_sec = None
        cur_heading = ""
        cur_body = []

    for line in lines:
        matched = _match_section_line(line)
        if matched is not None:
            flush_current()
            sec_no, rest = matched
            cur_sec = sec_no
            cur_heading, initial_body = _split_heading_and_body(rest, line.is_heading)
            if initial_body:
                cur_body.append(initial_body)
            continue

        if line.is_heading:
            flush_current()
            cur_sec = ""
            cur_heading = line.text
            continue

        cur_body.append(line.text)

    flush_current()

    clauses: list[ParsedClause] = []
    for idx, (sec_no, heading, body_parts) in enumerate(raw_sections):
        body_text = " ".join(body_parts).strip()
        if not body_text:
            # Skip parent container headers (e.g. "3 Controls" immediately followed by "3.1 ...")
            next_sec = raw_sections[idx + 1][0] if idx + 1 < len(raw_sections) else ""
            if sec_no and next_sec.startswith(f"{sec_no}."):
                continue
            if not sec_no and heading and next_sec:
                continue
            if heading:
                body_text = heading
            else:
                continue

        clauses.append(
            ParsedClause(
                section_no=sec_no,
                heading=heading,
                body=body_text,
                order=len(clauses) + 1,
            )
        )

    return clauses


def parse_document_bytes(
    data: bytes,
    filename: str | None,
    content_type: str | None = None,
    max_bytes: int = 50 * 1024 * 1024,
) -> tuple[DocumentKind, int, list[ParsedClause]]:
    """Validate and parse a PDF or DOCX payload into ordered ParsedClause objects."""
    kind = validate_file_type(filename, content_type)
    if len(data) == 0:
        raise InvalidDocumentError("Uploaded file is empty.")
    if len(data) > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise FileTooLargeError(f"File exceeds maximum allowed size of {limit_mb} MB.")

    lines, page_count = _extract_pdf_lines(data) if kind == "pdf" else _extract_docx_lines(data)
    clauses = split_into_clauses(lines)
    if not clauses:
        raise InvalidDocumentError("Uploaded document contains no extractable clause text.")

    return kind, page_count, clauses
