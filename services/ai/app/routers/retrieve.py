from fastapi import APIRouter, Depends, HTTPException, status

from app.schemas import RetrieveRequest, RetrieveResponse
from app.services.retriever import RetrievalService, get_retrieval_service

router = APIRouter(tags=["retrieval"])


@router.post(
    "/retrieve",
    response_model=RetrieveResponse,
    summary="Fuse keyword/vector candidates via RRF and re-rank with multilingual cross-encoder",
)
def retrieve_clauses(
    payload: RetrieveRequest,
    retrieval_service: RetrievalService = Depends(get_retrieval_service),
) -> RetrieveResponse:
    """Fuse ranks with RRF, score with the configured cross-encoder, and compute in_scope."""
    try:
        results, in_scope, best_score, effective_top_k, effective_threshold = (
            retrieval_service.retrieve(
                query=payload.query,
                candidates=payload.candidates,
                top_k=payload.top_k,
                score_threshold=payload.score_threshold,
            )
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    return RetrieveResponse(
        query=payload.query,
        results=results,
        count=len(results),
        top_k=effective_top_k,
        in_scope=in_scope,
        best_score=best_score,
        threshold=effective_threshold,
        model=retrieval_service.model_name,
    )
