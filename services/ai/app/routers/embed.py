from fastapi import APIRouter, Depends, HTTPException, status

from app.schemas import EmbedRequest, EmbedResponse
from app.services.embeddings import EmbeddingService, get_embedding_service

router = APIRouter(tags=["embeddings"])


@router.post(
    "/embed",
    response_model=EmbedResponse,
    summary="Generate normalized multilingual embeddings",
)
def create_embeddings(
    payload: EmbedRequest,
    embedding_service: EmbeddingService = Depends(get_embedding_service),
) -> EmbedResponse:
    """Embed texts using intfloat/multilingual-e5-small with mandatory E5 prefixes."""
    try:
        vectors = embedding_service.embed_texts(
            texts=payload.texts,
            input_type=payload.input_type,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc

    return EmbedResponse(
        embeddings=vectors,
        model=embedding_service.model_name,
        dimension=embedding_service.expected_dim,
        count=len(vectors),
    )
