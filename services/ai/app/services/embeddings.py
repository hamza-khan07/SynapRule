import math
from collections.abc import Callable, Sequence
from threading import Lock
from typing import Any, Protocol

from app.config import get_settings
from app.schemas import InputType

INPUT_PREFIXES: dict[InputType, str] = {
    "query": "query: ",
    "passage": "passage: ",
}


class TextEncoder(Protocol):
    """Structural interface satisfied by SentenceTransformer and test mocks."""

    def encode(
        self,
        sentences: list[str],
        *,
        batch_size: int = 32,
        normalize_embeddings: bool = True,
        show_progress_bar: bool = False,
    ) -> Any: ...


def _load_sentence_transformer(model_name: str, device: str) -> TextEncoder:
    """Lazily import and load SentenceTransformer on CPU."""
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(model_name, device=device)


def _normalize_vector(raw_vector: Sequence[float] | Any, expected_dim: int) -> list[float]:
    """Convert raw model output row into an L2-normalized float list of expected_dim."""
    values = [float(x) for x in raw_vector]
    if len(values) != expected_dim:
        raise ValueError(
            f"Expected {expected_dim}-dim embedding vector, got {len(values)} dimensions"
        )
    norm = math.sqrt(sum(v * v for v in values))
    if norm == 0.0:
        raise ValueError("Embedding vector must have non-zero magnitude")
    if not math.isclose(norm, 1.0, rel_tol=1e-5, abs_tol=1e-5):
        values = [v / norm for v in values]
    return values


def format_prefixed_texts(texts: Sequence[str], input_type: InputType) -> list[str]:
    """Prepend mandatory E5 'query: ' or 'passage: ' prefix to each text."""
    prefix = INPUT_PREFIXES.get(input_type)
    if prefix is None:
        raise ValueError(f"Unsupported input_type: {input_type}")

    formatted: list[str] = []
    for text in texts:
        cleaned = text.strip()
        if not cleaned:
            raise ValueError("Input texts must not contain empty values")
        formatted.append(f"{prefix}{cleaned}")
    return formatted


class EmbeddingService:
    """Lazy-initialized CPU embedding service for intfloat/multilingual-e5-small."""

    def __init__(
        self,
        model_name: str,
        expected_dim: int = 384,
        batch_size: int = 32,
        device: str = "cpu",
        model_loader: Callable[[str, str], TextEncoder] | None = None,
    ) -> None:
        if expected_dim <= 0:
            raise ValueError("expected_dim must be positive")
        if batch_size <= 0:
            raise ValueError("batch_size must be positive")

        self.model_name = model_name
        self.expected_dim = expected_dim
        self.batch_size = batch_size
        self.device = device
        self._model_loader = model_loader or _load_sentence_transformer
        self._model: TextEncoder | None = None
        self._lock = Lock()

    def _get_model(self) -> TextEncoder:
        """Lazily load and cache the underlying encoder instance."""
        if self._model is None:
            with self._lock:
                if self._model is None:
                    self._model = self._model_loader(self.model_name, self.device)
        return self._model

    def embed_texts(
        self,
        texts: Sequence[str],
        input_type: InputType,
        batch_size: int | None = None,
    ) -> list[list[float]]:
        """Encode texts in batches with mandatory prefixes and L2 normalization."""
        effective_batch_size = self.batch_size if batch_size is None else batch_size
        if effective_batch_size <= 0:
            raise ValueError("batch_size must be positive")
        if not texts:
            return []

        prefixed = format_prefixed_texts(texts, input_type)
        model = self._get_model()

        vectors: list[list[float]] = []
        for start in range(0, len(prefixed), effective_batch_size):
            batch = prefixed[start : start + effective_batch_size]
            encoded = model.encode(
                batch,
                batch_size=len(batch),
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            for row in encoded:
                vectors.append(_normalize_vector(row, self.expected_dim))
        return vectors


_singleton_lock = Lock()
_embedding_service: EmbeddingService | None = None


def get_embedding_service() -> EmbeddingService:
    """Return the process-wide lazy singleton EmbeddingService."""
    global _embedding_service
    if _embedding_service is None:
        with _singleton_lock:
            if _embedding_service is None:
                cfg = get_settings()
                _embedding_service = EmbeddingService(
                    model_name=cfg.EMBEDDING_MODEL,
                    expected_dim=cfg.EMBEDDING_DIM,
                    batch_size=cfg.EMBEDDING_BATCH_SIZE,
                    device="cpu",
                )
    return _embedding_service


def reset_embedding_service() -> None:
    """Reset the singleton EmbeddingService instance (for tests)."""
    global _embedding_service
    with _singleton_lock:
        _embedding_service = None
