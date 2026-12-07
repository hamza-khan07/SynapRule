import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from threading import Lock
from typing import Any, Protocol

from app.config import get_settings
from app.schemas import RetrieveCandidate, RetrievedClause


class CrossEncoderProtocol(Protocol):
    """Structural interface satisfied by sentence_transformers.CrossEncoder and test mocks."""

    def predict(
        self,
        sentences: list[tuple[str, str]],
        *,
        batch_size: int = 16,
        show_progress_bar: bool = False,
    ) -> Any: ...


@dataclass(frozen=True)
class FusedCandidate:
    """Unique candidate clause annotated with merged modality ranks and RRF score."""

    clause_id: str
    section_no: str
    heading: str
    body: str
    keyword_rank: int | None
    vector_rank: int | None
    rrf_score: float


def _load_cross_encoder(model_name: str, device: str) -> CrossEncoderProtocol:
    """Lazily import and load SentenceTransformers CrossEncoder on CPU.

    Sigmoid is forced so every model returns 0..1 scores: bge-reranker already defaults to it,
    but some re-rankers (for example the mMARCO MiniLM family) ship an Identity activation and
    would otherwise return raw logits.
    """
    from sentence_transformers import CrossEncoder
    from torch import nn

    return CrossEncoder(
        model_name,
        device=device,
        trust_remote_code=False,
        default_activation_function=nn.Sigmoid(),
    )


def _format_clause_for_rerank(candidate: FusedCandidate) -> str:
    """Build passage text combining optional section/heading header with clause body."""
    header = " ".join(part for part in (candidate.section_no, candidate.heading) if part).strip()
    if header:
        return f"{header}\n{candidate.body}"
    return candidate.body


def _coerce_rerank_score(raw_value: Any) -> float:
    """Validate finite cross-encoder score in [0.0, 1.0], allowing minimal FP rounding drift."""
    score = float(raw_value)
    if not math.isfinite(score):
        raise ValueError("Re-ranker produced a non-finite score")
    if -1e-5 <= score < 0.0:
        return 0.0
    if 1.0 < score <= 1.0 + 1e-5:
        return 1.0
    if not 0.0 <= score <= 1.0:
        raise ValueError(f"Expected re-ranker score within [0.0, 1.0], got {score}")
    return score


def _best_min_rank(candidate: FusedCandidate) -> float:
    ranks = [float(r) for r in (candidate.keyword_rank, candidate.vector_rank) if r is not None]
    return min(ranks) if ranks else math.inf


def reciprocal_rank_fusion(
    candidates: Sequence[RetrieveCandidate],
    k: int = 60,
) -> list[FusedCandidate]:
    """Fuse keyword and vector ranks per unique clause_id via Reciprocal Rank Fusion."""
    if k <= 0:
        raise ValueError("RRF constant k must be positive")
    if not candidates:
        return []

    merged: dict[str, tuple[int, RetrieveCandidate]] = {}
    for order_idx, item in enumerate(candidates):
        existing_pair = merged.get(item.clause_id)
        if existing_pair is None:
            merged[item.clause_id] = (order_idx, item)
            continue

        first_idx, existing = existing_pair
        kw_ranks = [r for r in (existing.keyword_rank, item.keyword_rank) if r is not None]
        vec_ranks = [r for r in (existing.vector_rank, item.vector_rank) if r is not None]
        combined = RetrieveCandidate(
            clause_id=existing.clause_id,
            section_no=existing.section_no or item.section_no,
            heading=existing.heading or item.heading,
            body=existing.body,
            keyword_rank=min(kw_ranks) if kw_ranks else None,
            vector_rank=min(vec_ranks) if vec_ranks else None,
        )
        merged[item.clause_id] = (first_idx, combined)

    fused: list[tuple[int, FusedCandidate]] = []
    for first_idx, entry in merged.values():
        rrf = 0.0
        if entry.keyword_rank is not None:
            rrf += 1.0 / (k + entry.keyword_rank)
        if entry.vector_rank is not None:
            rrf += 1.0 / (k + entry.vector_rank)
        fused.append(
            (
                first_idx,
                FusedCandidate(
                    clause_id=entry.clause_id,
                    section_no=entry.section_no,
                    heading=entry.heading,
                    body=entry.body,
                    keyword_rank=entry.keyword_rank,
                    vector_rank=entry.vector_rank,
                    rrf_score=rrf,
                ),
            )
        )

    fused.sort(key=lambda pair: (-pair[1].rrf_score, _best_min_rank(pair[1]), pair[0]))
    return [pair[1] for pair in fused]


class RetrievalService:
    """Lazy-initialized RRF fusion and multilingual cross-encoder re-ranking service."""

    def __init__(
        self,
        model_name: str,
        rrf_k: int = 60,
        max_rerank_candidates: int = 20,
        default_top_k: int = 5,
        score_threshold: float = 0.50,
        batch_size: int = 16,
        device: str = "cpu",
        model_loader: Callable[[str, str], CrossEncoderProtocol] | None = None,
    ) -> None:
        if rrf_k <= 0:
            raise ValueError("rrf_k must be positive")
        if max_rerank_candidates <= 0:
            raise ValueError("max_rerank_candidates must be positive")
        if default_top_k <= 0:
            raise ValueError("default_top_k must be positive")
        if batch_size <= 0:
            raise ValueError("batch_size must be positive")
        if not 0.0 <= score_threshold <= 1.0:
            raise ValueError("score_threshold must be between 0.0 and 1.0")

        self.model_name = model_name
        self.rrf_k = rrf_k
        self.max_rerank_candidates = max_rerank_candidates
        self.default_top_k = default_top_k
        self.score_threshold = score_threshold
        self.batch_size = batch_size
        self.device = device
        self._model_loader = model_loader or _load_cross_encoder
        self._model: CrossEncoderProtocol | None = None
        self._lock = Lock()

    def _get_model(self) -> CrossEncoderProtocol:
        """Lazily load and cache the underlying cross-encoder instance."""
        if self._model is None:
            with self._lock:
                if self._model is None:
                    self._model = self._model_loader(self.model_name, self.device)
        return self._model

    def _predict_scores(self, pairs: list[tuple[str, str]]) -> list[float]:
        model = self._get_model()
        scores: list[float] = []
        for start in range(0, len(pairs), self.batch_size):
            batch = pairs[start : start + self.batch_size]
            raw_scores = model.predict(
                batch,
                batch_size=len(batch),
                show_progress_bar=False,
            )
            scores.extend(_coerce_rerank_score(value) for value in raw_scores)
        if len(scores) != len(pairs):
            raise ValueError(f"Expected {len(pairs)} re-ranker scores, received {len(scores)}")
        return scores

    def retrieve(
        self,
        query: str,
        candidates: Sequence[RetrieveCandidate],
        top_k: int | None = None,
        score_threshold: float | None = None,
    ) -> tuple[list[RetrievedClause], bool, float, int, float]:
        """Fuse candidates with RRF, re-rank top candidates on CPU, and evaluate scope."""
        clean_query = query.strip()
        if not clean_query:
            raise ValueError("query must not be empty")

        effective_top_k = self.default_top_k if top_k is None else top_k
        if effective_top_k <= 0:
            raise ValueError("top_k must be positive")

        effective_threshold = self.score_threshold if score_threshold is None else score_threshold
        if not 0.0 <= effective_threshold <= 1.0:
            raise ValueError("score_threshold must be between 0.0 and 1.0")

        fused = reciprocal_rank_fusion(candidates, k=self.rrf_k)
        if not fused:
            return [], False, 0.0, effective_top_k, effective_threshold

        pool_limit = max(self.max_rerank_candidates, effective_top_k)
        rerank_pool = fused[:pool_limit]
        pairs = [(clean_query, _format_clause_for_rerank(item)) for item in rerank_pool]
        scores = self._predict_scores(pairs)

        scored_items = list(zip(rerank_pool, scores, strict=True))
        scored_items.sort(key=lambda pair: (-pair[1], -pair[0].rrf_score))

        top_items = scored_items[:effective_top_k]
        results = [
            RetrievedClause(
                clause_id=item.clause_id,
                section_no=item.section_no,
                heading=item.heading,
                body=item.body,
                score=score,
                rrf_score=item.rrf_score,
                keyword_rank=item.keyword_rank,
                vector_rank=item.vector_rank,
                rank=idx,
            )
            for idx, (item, score) in enumerate(top_items, start=1)
        ]

        best_score = results[0].score if results else 0.0
        in_scope = bool(results) and best_score >= effective_threshold
        return results, in_scope, best_score, effective_top_k, effective_threshold


_singleton_lock = Lock()
_retrieval_service: RetrievalService | None = None


def get_retrieval_service() -> RetrievalService:
    """Return the process-wide lazy singleton RetrievalService."""
    global _retrieval_service
    if _retrieval_service is None:
        with _singleton_lock:
            if _retrieval_service is None:
                cfg = get_settings()
                _retrieval_service = RetrievalService(
                    model_name=cfg.RERANK_MODEL,
                    rrf_k=cfg.RRF_K,
                    max_rerank_candidates=cfg.RERANK_MAX_CANDIDATES,
                    default_top_k=cfg.RETRIEVE_TOP_K,
                    score_threshold=cfg.RETRIEVE_SCORE_THRESHOLD,
                    batch_size=cfg.RERANK_BATCH_SIZE,
                    device="cpu",
                )
    return _retrieval_service


def reset_retrieval_service() -> None:
    """Reset the singleton RetrievalService instance (for tests)."""
    global _retrieval_service
    with _singleton_lock:
        _retrieval_service = None
