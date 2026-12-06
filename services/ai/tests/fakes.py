"""Deterministic, dependency-free stand-ins for the real models (CI-fast pipeline tests)."""

import hashlib
import math
import re
from collections.abc import Iterator
from contextlib import contextmanager

from app.main import app
from app.services.embeddings import EmbeddingService, get_embedding_service
from app.services.retriever import RetrievalService, get_retrieval_service

_TOKEN_RE = re.compile(r"\w+", re.UNICODE)
_PREFIX_RE = re.compile(r"^(?:query|passage):\s*")
_STOPWORDS = {"the", "a", "an", "of", "to", "and", "or", "is", "in", "for", "be", "must", "by"}


def _tokens(text: str) -> list[str]:
    return [t for t in _TOKEN_RE.findall(text.lower()) if t not in _STOPWORDS]


class HashingEncoder:
    """Bag-of-words hashed into `dim` buckets, L2-normalized (stands in for e5-small)."""

    def __init__(self, dim: int = 384) -> None:
        self.dim = dim
        self.encoded: list[str] = []

    def encode(
        self,
        sentences: list[str],
        *,
        batch_size: int = 32,
        normalize_embeddings: bool = True,
        show_progress_bar: bool = False,
    ) -> list[list[float]]:
        vectors: list[list[float]] = []
        for sentence in sentences:
            self.encoded.append(sentence)
            vec = [0.0] * self.dim
            for token in _tokens(_PREFIX_RE.sub("", sentence)):
                bucket = int(hashlib.md5(token.encode("utf-8")).hexdigest(), 16) % self.dim
                vec[bucket] += 1.0
            norm = math.sqrt(sum(v * v for v in vec))
            if norm == 0.0:
                vec[0], norm = 1.0, 1.0
            vectors.append([v / norm for v in vec])
        return vectors


class OverlapCrossEncoder:
    """Scores (query, passage) by the share of query tokens found in the passage (0..1)."""

    def __init__(self) -> None:
        self.pair_count = 0

    def predict(
        self,
        sentences: list[tuple[str, str]],
        *,
        batch_size: int = 16,
        show_progress_bar: bool = False,
    ) -> list[float]:
        scores: list[float] = []
        for query, passage in sentences:
            self.pair_count += 1
            q = set(_tokens(query))
            p = set(_tokens(passage))
            scores.append(len(q & p) / len(q) if q else 0.0)
        return scores


@contextmanager
def fake_model_services() -> Iterator[tuple[HashingEncoder, OverlapCrossEncoder]]:
    """Override /embed and /retrieve dependencies with the fakes for the duration."""
    encoder = HashingEncoder()
    reranker = OverlapCrossEncoder()
    embedding_service = EmbeddingService(
        model_name="fake/e5", expected_dim=384, model_loader=lambda _m, _d: encoder
    )
    retrieval_service = RetrievalService(
        model_name="fake/reranker", model_loader=lambda _m, _d: reranker
    )
    app.dependency_overrides[get_embedding_service] = lambda: embedding_service
    app.dependency_overrides[get_retrieval_service] = lambda: retrieval_service
    try:
        yield encoder, reranker
    finally:
        app.dependency_overrides.pop(get_embedding_service, None)
        app.dependency_overrides.pop(get_retrieval_service, None)
