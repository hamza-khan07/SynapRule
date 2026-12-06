from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import Settings, get_settings
from app.schemas import ParseResponse
from app.services.parser import (
    FileTooLargeError,
    InvalidDocumentError,
    UnsupportedFileTypeError,
    parse_document_bytes,
    validate_file_type,
)

router = APIRouter(tags=["parsing"])

READ_CHUNK_BYTES = 1024 * 1024


async def _read_upload_with_limit(upload: UploadFile, max_bytes: int) -> bytes:
    """Read uploaded stream in chunks and abort early if max_bytes is exceeded."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            limit_mb = max_bytes // (1024 * 1024)
            raise FileTooLargeError(f"File exceeds maximum allowed size of {limit_mb} MB.")
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "/parse",
    response_model=ParseResponse,
    summary="Parse PDF or DOCX policy document into ordered clauses",
)
async def parse_document(
    file: UploadFile = File(...),
    current_settings: Settings = Depends(get_settings),
) -> ParseResponse:
    """Accept PDF/DOCX up to 50 MB and return structure-aware clause chunks."""
    try:
        validate_file_type(file.filename, file.content_type)
        raw_bytes = await _read_upload_with_limit(file, current_settings.MAX_UPLOAD_BYTES)
        kind, page_count, clauses = parse_document_bytes(
            data=raw_bytes,
            filename=file.filename,
            content_type=file.content_type,
            max_bytes=current_settings.MAX_UPLOAD_BYTES,
        )
    except UnsupportedFileTypeError as exc:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=str(exc),
        ) from exc
    except FileTooLargeError as exc:
        raise HTTPException(
            status_code=413,
            detail=str(exc),
        ) from exc
    except InvalidDocumentError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    finally:
        await file.close()

    return ParseResponse(
        filename=file.filename or f"document.{kind}",
        content_type=kind,
        page_count=page_count,
        clause_count=len(clauses),
        clauses=clauses,
    )
