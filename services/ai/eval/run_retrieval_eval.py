"""Retrieval benchmark for RQ1 / RQ4 (FR-1.4, FR-1.5, FR-5.7, PR-07).

Runs the golden query sets against the live AI service and reports, per language
(English, Urdu, Roman-Urdu) and per pipeline stage (keyword, dense, RRF, re-ranked):
Recall@3, Recall@5, Hit@5 and MRR. It also sweeps the /retrieve relevance threshold
over in-scope (golden) and out-of-scope (FR-5.7 negative) queries.

The PostgreSQL side is simulated in memory so the benchmark needs only the AI service:
  * keyword search: BM25 over ``section_no || ' ' || body`` with 'simple' tokenization
    (lowercase, no stemming, no stopwords) and OR semantics, mirroring ADR-005;
  * dense search: cosine similarity of ``POST /embed`` vectors ("query"/"passage").
Both candidate lists are then sent to ``POST /retrieve`` exactly as apps/api will.

Usage (AI service running, e.g. ``docker compose up -d ai``):
    python eval/run_retrieval_eval.py --base-url http://localhost:8000
    python eval/run_retrieval_eval.py --limit 5          # quick smoke run
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
import sys
import time
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

SERVICE_ROOT = Path(__file__).resolve().parents[1]
EVAL_DIR = SERVICE_ROOT / "eval"
RESULTS_DIR = EVAL_DIR / "results"
GOLDEN_FILES = ("demo-bank-golden-queries.json", "demo-law-firm-golden-queries.json")
OUT_OF_SCOPE_FILE = "out-of-scope-queries.json"
LANGS = ("en", "ur", "roman_ur")
LANG_LABELS = {"en": "English", "ur": "Urdu", "roman_ur": "Roman-Urdu"}
STAGES = ("keyword", "dense", "rrf", "rerank")
TOKEN_RE = re.compile(r"\w+", re.UNICODE)
EMBED_BATCH = 64

# PR-07 targets (SRDS Table 4.x): Recall@5 >= 0.85 English; Urdu/Roman-Urdu within 10 points.
TARGET_RECALL_AT_5 = 0.85
TARGET_MAX_GAP_POINTS = 10.0
# Raw bge-reranker sigmoid scores are tiny for out-of-scope text (<1e-3), so sweep a fine
# low range as well as the coarse 0.05 grid.
THRESHOLD_GRID = (0.0005, 0.001, 0.002, 0.005, 0.01, 0.02) + tuple(
    round(0.05 * i, 2) for i in range(1, 20)
)


class HttpClient(Protocol):
    """Subset of httpx.Client / fastapi.testclient.TestClient used by the benchmark."""

    def get(self, url: str, **kwargs: Any) -> Any: ...

    def post(self, url: str, **kwargs: Any) -> Any: ...


# --------------------------------------------------------------------------- #
# Pure helpers (unit tested)
# --------------------------------------------------------------------------- #


def tokenize(text: str) -> list[str]:
    """Approximate PostgreSQL to_tsvector('simple'): lowercase word tokens, no stemming."""
    return TOKEN_RE.findall(text.lower())


class BM25Index:
    """Minimal Okapi BM25 with OR query semantics."""

    def __init__(self, documents: Sequence[str], k1: float = 1.2, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self._tf = [Counter(tokenize(doc)) for doc in documents]
        self._len = [sum(tf.values()) for tf in self._tf]
        self._avgdl = (sum(self._len) / len(self._len)) if self._len else 1.0
        df: Counter[str] = Counter()
        for tf in self._tf:
            df.update(tf.keys())
        n_docs = len(documents)
        self._idf = {term: math.log(1.0 + (n_docs - n + 0.5) / (n + 0.5)) for term, n in df.items()}

    def scores(self, query: str) -> list[float]:
        terms = set(tokenize(query))
        out: list[float] = []
        for tf, length in zip(self._tf, self._len, strict=True):
            score = 0.0
            norm = self.k1 * (1.0 - self.b + self.b * length / (self._avgdl or 1.0))
            for term in terms:
                freq = tf.get(term, 0)
                if freq:
                    score += self._idf[term] * freq * (self.k1 + 1.0) / (freq + norm)
            out.append(score)
        return out

    def rank(self, query: str, limit: int) -> list[int]:
        """Return document indexes with a positive score, best first (ties by index)."""
        scored = [(s, i) for i, s in enumerate(self.scores(query)) if s > 0.0]
        scored.sort(key=lambda pair: (-pair[0], pair[1]))
        return [i for _s, i in scored[:limit]]


def dense_rank(
    query_vec: Sequence[float], doc_vecs: Sequence[Sequence[float]], limit: int
) -> list[int]:
    """Rank documents by dot product (vectors are L2-normalized, so this is cosine)."""
    scored = [
        (sum(a * b for a, b in zip(query_vec, vec, strict=True)), i)
        for i, vec in enumerate(doc_vecs)
    ]
    scored.sort(key=lambda pair: (-pair[0], pair[1]))
    return [i for _s, i in scored[:limit]]


def rrf_rank(keyword: Sequence[int], dense: Sequence[int], k: int = 60) -> list[int]:
    """Reciprocal Rank Fusion of two ranked index lists (same formula as /retrieve)."""
    fused: dict[int, float] = {}
    for ranked in (keyword, dense):
        for pos, idx in enumerate(ranked, start=1):
            fused[idx] = fused.get(idx, 0.0) + 1.0 / (k + pos)
    return [idx for idx, _ in sorted(fused.items(), key=lambda kv: (-kv[1], kv[0]))]


def recall_at_k(ranked: Sequence[str], expected: Iterable[str], k: int) -> float:
    """Fraction of expected section numbers present in the top-k ranked sections."""
    wanted = set(expected)
    if not wanted:
        raise ValueError("expected section list must not be empty")
    return len(wanted & set(ranked[:k])) / len(wanted)


def hit_at_k(ranked: Sequence[str], expected: Iterable[str], k: int) -> float:
    """1.0 if any expected section appears in the top-k, else 0.0."""
    return 1.0 if set(expected) & set(ranked[:k]) else 0.0


def reciprocal_rank(ranked: Sequence[str], expected: Iterable[str]) -> float:
    """1 / position of the first relevant section, 0.0 when none is retrieved."""
    wanted = set(expected)
    for pos, section in enumerate(ranked, start=1):
        if section in wanted:
            return 1.0 / pos
    return 0.0


def percentile(values: Sequence[float], pct: float) -> float:
    """Nearest-rank percentile (pct in 0..100)."""
    if not values:
        return 0.0
    ordered = sorted(values)
    rank = max(1, math.ceil(pct / 100.0 * len(ordered)))
    return ordered[rank - 1]


def sweep_thresholds(
    in_scope_scores: Sequence[float],
    out_scope_scores: Sequence[float],
    thresholds: Sequence[float],
) -> list[dict[str, float]]:
    """Per threshold: in-scope accept rate, out-of-scope reject rate, balanced accuracy."""
    rows: list[dict[str, float]] = []
    for t in thresholds:
        tpr = (
            sum(s >= t for s in in_scope_scores) / len(in_scope_scores) if in_scope_scores else 0.0
        )
        tnr = (
            sum(s < t for s in out_scope_scores) / len(out_scope_scores)
            if out_scope_scores
            else 0.0
        )
        rows.append(
            {
                "threshold": round(t, 4),
                "in_scope_accept": tpr,
                "out_scope_reject": tnr,
                "balanced_accuracy": (tpr + tnr) / 2.0,
            }
        )
    return rows


def pick_threshold(rows: Sequence[dict[str, float]]) -> float:
    """Best balanced accuracy; among ties take the middle threshold (largest safety margin)."""
    best = max(row["balanced_accuracy"] for row in rows)
    tied = [row["threshold"] for row in rows if math.isclose(row["balanced_accuracy"], best)]
    return tied[len(tied) // 2]


def resolve_source(rel_path: str) -> Path:
    """Resolve a repo-relative 'services/ai/...' path against this service root."""
    marker = "services/ai/"
    cleaned = rel_path.replace("\\", "/")
    if cleaned.startswith(marker):
        cleaned = cleaned[len(marker) :]
    return SERVICE_ROOT / cleaned


# --------------------------------------------------------------------------- #
# Service calls
# --------------------------------------------------------------------------- #


@dataclass(frozen=True)
class IndexedClause:
    clause_id: str
    section_no: str
    heading: str
    body: str

    @property
    def keyword_text(self) -> str:
        # Mirrors ADR-005: to_tsvector('simple', section_no || ' ' || body)
        return f"{self.section_no} {self.body}"

    @property
    def passage_text(self) -> str:
        # Same "header\nbody" layout /retrieve uses for the cross-encoder.
        header = " ".join(p for p in (self.section_no, self.heading) if p).strip()
        return f"{header}\n{self.body}" if header else self.body


@dataclass
class PackIndex:
    pack: str
    clauses: list[IndexedClause]
    vectors: list[list[float]]
    bm25: BM25Index


@dataclass
class Timings:
    embed_query_ms: list[float] = field(default_factory=list)
    retrieve_ms: list[float] = field(default_factory=list)
    embed_passages_ms: list[float] = field(default_factory=list)
    parse_ms: list[float] = field(default_factory=list)


def _check(response: Any, what: str) -> dict[str, Any]:
    if response.status_code != 200:
        raise RuntimeError(f"{what} failed with HTTP {response.status_code}: {response.text}")
    return response.json()


def embed(
    client: HttpClient, texts: Sequence[str], input_type: str, timeout: float
) -> list[list[float]]:
    vectors: list[list[float]] = []
    for start in range(0, len(texts), EMBED_BATCH):
        batch = list(texts[start : start + EMBED_BATCH])
        body = _check(
            client.post("/embed", json={"texts": batch, "input_type": input_type}, timeout=timeout),
            "POST /embed",
        )
        vectors.extend(body["embeddings"])
    return vectors


def build_pack_index(
    client: HttpClient, pack: str, document: Path, timings: Timings, timeout: float
) -> PackIndex:
    mime = (
        "application/pdf"
        if document.suffix.lower() == ".pdf"
        else ("application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    )
    started = time.perf_counter()
    parsed = _check(
        client.post(
            "/parse", files={"file": (document.name, document.read_bytes(), mime)}, timeout=timeout
        ),
        f"POST /parse ({document.name})",
    )
    timings.parse_ms.append((time.perf_counter() - started) * 1000)

    clauses = [
        IndexedClause(
            clause_id=f"{pack}:{c['order']}",
            section_no=c["section_no"],
            heading=c["heading"],
            body=c["body"],
        )
        for c in parsed["clauses"]
    ]
    started = time.perf_counter()
    vectors = embed(client, [c.passage_text for c in clauses], "passage", timeout)
    timings.embed_passages_ms.append((time.perf_counter() - started) * 1000)
    return PackIndex(
        pack=pack,
        clauses=clauses,
        vectors=vectors,
        bm25=BM25Index([c.keyword_text for c in clauses]),
    )


@dataclass
class QueryRun:
    rankings: dict[str, list[str]]
    best_score: float
    in_scope: bool


def run_query(
    client: HttpClient,
    index: PackIndex,
    query: str,
    *,
    per_modality: int,
    top_k: int,
    rrf_k: int,
    timings: Timings,
    timeout: float,
) -> QueryRun:
    keyword = index.bm25.rank(query, per_modality)

    started = time.perf_counter()
    query_vec = embed(client, [query], "query", timeout)[0]
    timings.embed_query_ms.append((time.perf_counter() - started) * 1000)
    dense = dense_rank(query_vec, index.vectors, per_modality)

    ranks: dict[int, dict[str, int]] = {}
    for pos, idx in enumerate(keyword, start=1):
        ranks.setdefault(idx, {})["keyword_rank"] = pos
    for pos, idx in enumerate(dense, start=1):
        ranks.setdefault(idx, {})["vector_rank"] = pos
    candidates = [
        {
            "clause_id": index.clauses[idx].clause_id,
            "section_no": index.clauses[idx].section_no,
            "heading": index.clauses[idx].heading,
            "body": index.clauses[idx].body,
            **rank_fields,
        }
        for idx, rank_fields in ranks.items()
    ]

    started = time.perf_counter()
    # score_threshold=0 so every query returns its raw best score for the sweep.
    body = _check(
        client.post(
            "/retrieve",
            json={"query": query, "candidates": candidates, "top_k": top_k, "score_threshold": 0.0},
            timeout=timeout,
        ),
        "POST /retrieve",
    )
    timings.retrieve_ms.append((time.perf_counter() - started) * 1000)

    def sections(idxs: Iterable[int]) -> list[str]:
        return [index.clauses[i].section_no for i in idxs]

    return QueryRun(
        rankings={
            "keyword": sections(keyword),
            "dense": sections(dense),
            "rrf": sections(rrf_rank(keyword, dense, k=rrf_k)),
            "rerank": [r["section_no"] for r in body["results"]],
        },
        best_score=float(body["best_score"]),
        in_scope=bool(body["in_scope"]),
    )


# --------------------------------------------------------------------------- #
# Benchmark
# --------------------------------------------------------------------------- #


def _mean(values: Sequence[float]) -> float:
    return statistics.fmean(values) if values else 0.0


def load_json(name: str) -> dict[str, Any]:
    return json.loads((EVAL_DIR / name).read_text(encoding="utf-8"))


def run_benchmark(
    client: HttpClient,
    *,
    per_modality: int = 20,
    top_k: int = 5,
    rrf_k: int = 60,
    doc_format: str = "pdf",
    limit: int | None = None,
    timeout: float = 300.0,
    log: Any = print,
) -> dict[str, Any]:
    """Run golden + out-of-scope queries and return a JSON-serialisable report."""
    health = _check(client.get("/health", timeout=timeout), "GET /health")
    configured_threshold = float(health.get("retrieve_score_threshold", 0.5))
    timings = Timings()

    per_query: list[dict[str, Any]] = []
    in_scope_scores: dict[str, list[float]] = {lang: [] for lang in LANGS}
    out_scope_scores: dict[str, list[float]] = {lang: [] for lang in LANGS}
    out_scope_rows: list[dict[str, Any]] = []
    indexes: list[PackIndex] = []

    for golden_name in GOLDEN_FILES:
        golden = load_json(golden_name)
        pack = golden["policy_pack"]
        document = next(
            resolve_source(p) for p in golden["source_documents"] if p.endswith(f".{doc_format}")
        )
        index = build_pack_index(client, pack, document, timings, timeout)
        indexes.append(index)
        log(f"[{pack}] indexed {len(index.clauses)} clauses from {document.name}")

        items = golden["queries"][:limit] if limit else golden["queries"]
        for n, item in enumerate(items, start=1):
            for lang in LANGS:
                run = run_query(
                    client,
                    index,
                    item["queries"][lang],
                    per_modality=per_modality,
                    top_k=top_k,
                    rrf_k=rrf_k,
                    timings=timings,
                    timeout=timeout,
                )
                expected = item["expected_section_nos"]
                metrics = {
                    stage: {
                        "recall@3": recall_at_k(ranking, expected, 3),
                        "recall@5": recall_at_k(ranking, expected, 5),
                        "hit@5": hit_at_k(ranking, expected, 5),
                        "mrr": reciprocal_rank(ranking, expected),
                    }
                    for stage, ranking in run.rankings.items()
                }
                in_scope_scores[lang].append(run.best_score)
                per_query.append(
                    {
                        "pack": pack,
                        "id": item["id"],
                        "lang": lang,
                        "expected": expected,
                        "reranked": run.rankings["rerank"],
                        "best_score": round(run.best_score, 6),
                        "metrics": metrics,
                    }
                )
            log(f"[{pack}] {n}/{len(items)} golden queries done")

    oos = load_json(OUT_OF_SCOPE_FILE)
    oos_items = oos["queries"][:limit] if limit else oos["queries"]
    for index in indexes:
        for item in oos_items:
            for lang in LANGS:
                run = run_query(
                    client,
                    index,
                    item["queries"][lang],
                    per_modality=per_modality,
                    top_k=top_k,
                    rrf_k=rrf_k,
                    timings=timings,
                    timeout=timeout,
                )
                out_scope_scores[lang].append(run.best_score)
                out_scope_rows.append(
                    {
                        "pack": index.pack,
                        "id": item["id"],
                        "lang": lang,
                        "best_score": round(run.best_score, 6),
                        "top_section": run.rankings["rerank"][0] if run.rankings["rerank"] else "",
                    }
                )
        log(f"[{index.pack}] out-of-scope queries done")

    return build_report(
        health=health,
        per_query=per_query,
        out_scope_rows=out_scope_rows,
        in_scope_scores=in_scope_scores,
        out_scope_scores=out_scope_scores,
        configured_threshold=configured_threshold,
        latency=summarize_latency(timings),
        settings={
            "per_modality": per_modality,
            "top_k": top_k,
            "rrf_k": rrf_k,
            "doc_format": doc_format,
            "limit": limit,
        },
    )


def summarize_latency(timings: Timings) -> dict[str, Any]:
    return {
        "embed_query": {
            "p50": round(percentile(timings.embed_query_ms, 50), 1),
            "p95": round(percentile(timings.embed_query_ms, 95), 1),
        },
        "retrieve": {
            "p50": round(percentile(timings.retrieve_ms, 50), 1),
            "p95": round(percentile(timings.retrieve_ms, 95), 1),
        },
        "parse_per_pack": [round(v, 1) for v in timings.parse_ms],
        "embed_passages_per_pack": [round(v, 1) for v in timings.embed_passages_ms],
    }


def rebuild_report(previous: dict[str, Any], threshold: float | None = None) -> dict[str, Any]:
    """Recompute metrics and the threshold sweep from a saved report (no model calls)."""
    in_scope: dict[str, list[float]] = {lang: [] for lang in LANGS}
    out_scope: dict[str, list[float]] = {lang: [] for lang in LANGS}
    for row in previous["per_query"]:
        in_scope[row["lang"]].append(float(row["best_score"]))
    for row in previous["out_of_scope"]:
        out_scope[row["lang"]].append(float(row["best_score"]))
    configured = previous["scope"]["configured_threshold"] if threshold is None else threshold
    return build_report(
        health=previous["service"],
        per_query=previous["per_query"],
        out_scope_rows=previous["out_of_scope"],
        in_scope_scores=in_scope,
        out_scope_scores=out_scope,
        configured_threshold=float(configured),
        latency=previous["latency_ms"],
        settings=previous["settings"],
    )


def build_report(
    *,
    health: dict[str, Any],
    per_query: list[dict[str, Any]],
    out_scope_rows: list[dict[str, Any]],
    in_scope_scores: dict[str, list[float]],
    out_scope_scores: dict[str, list[float]],
    configured_threshold: float,
    latency: dict[str, Any],
    settings: dict[str, Any],
) -> dict[str, Any]:
    packs = sorted({row["pack"] for row in per_query})
    summary: dict[str, Any] = {}
    for scope in ["all", *packs]:
        rows = [r for r in per_query if scope == "all" or r["pack"] == scope]
        summary[scope] = {
            stage: {
                lang: {
                    metric: round(
                        _mean([r["metrics"][stage][metric] for r in rows if r["lang"] == lang]), 4
                    )
                    for metric in ("recall@3", "recall@5", "hit@5", "mrr")
                }
                for lang in LANGS
            }
            for stage in STAGES
        }

    final = summary["all"]["rerank"]
    en_r5 = final["en"]["recall@5"]
    gaps = {lang: round((en_r5 - final[lang]["recall@5"]) * 100, 2) for lang in ("ur", "roman_ur")}
    pr07 = {
        "en_recall@5": en_r5,
        "en_target_met": en_r5 >= TARGET_RECALL_AT_5,
        "gap_points": gaps,
        "gap_target_met": all(g <= TARGET_MAX_GAP_POINTS for g in gaps.values()),
    }

    thresholds = sorted(set(THRESHOLD_GRID) | {configured_threshold})
    all_in = [s for lang in LANGS for s in in_scope_scores[lang]]
    all_out = [s for lang in LANGS for s in out_scope_scores[lang]]
    sweep = sweep_thresholds(all_in, all_out, thresholds)
    recommended = pick_threshold(sweep) if all_in and all_out else configured_threshold

    def at_threshold(t: float) -> dict[str, dict[str, float]]:
        return {
            lang: sweep_thresholds(in_scope_scores[lang], out_scope_scores[lang], [t])[0]
            for lang in LANGS
        }

    def dist(values: Sequence[float]) -> dict[str, float]:
        return {
            "min": round(min(values), 6) if values else 0.0,
            "p10": round(percentile(values, 10), 6),
            "median": round(percentile(values, 50), 6),
            "p90": round(percentile(values, 90), 6),
            "max": round(max(values), 6) if values else 0.0,
        }

    return {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "service": health,
        "settings": settings,
        "query_counts": {
            "golden": len(per_query),
            "out_of_scope": len(out_scope_rows),
        },
        "summary": summary,
        "pr07": pr07,
        "scope": {
            "configured_threshold": configured_threshold,
            "recommended_threshold": recommended,
            "in_scope_score_dist": {lang: dist(in_scope_scores[lang]) for lang in LANGS},
            "out_scope_score_dist": {lang: dist(out_scope_scores[lang]) for lang in LANGS},
            "at_configured": at_threshold(configured_threshold),
            "at_recommended": at_threshold(recommended),
            "sweep": sweep,
        },
        "latency_ms": latency,
        "per_query": per_query,
        "out_of_scope": out_scope_rows,
    }


def render_markdown(report: dict[str, Any]) -> str:
    lines: list[str] = []
    svc = report["service"]
    lines.append(f"# Retrieval evaluation — {report['generated_at']}")
    lines.append("")
    lines.append(
        f"Embedding `{svc.get('embedding_model')}` · re-ranker `{svc.get('rerank_model')}` · "
        f"golden queries {report['query_counts']['golden']} · "
        f"out-of-scope queries {report['query_counts']['out_of_scope']} · "
        f"settings `{json.dumps(report['settings'])}`"
    )
    lines.append("")
    lines.append("## Recall@5 / MRR by stage and language (all packs)")
    lines.append("")
    lines.append(
        "| Stage | " + " | ".join(f"{LANG_LABELS[lg]} R@5 / R@3 / MRR" for lg in LANGS) + " |"
    )
    lines.append("| :--- | " + " | ".join(":---:" for _ in LANGS) + " |")
    for stage in STAGES:
        cells = []
        for lang in LANGS:
            m = report["summary"]["all"][stage][lang]
            cells.append(f"{m['recall@5']:.3f} / {m['recall@3']:.3f} / {m['mrr']:.3f}")
        lines.append(f"| {stage} | " + " | ".join(cells) + " |")
    lines.append("")
    for pack, stages in report["summary"].items():
        if pack == "all":
            continue
        m = stages["rerank"]
        lines.append(
            f"- **{pack}** re-ranked R@5: "
            + ", ".join(f"{LANG_LABELS[lg]} {m[lg]['recall@5']:.3f}" for lg in LANGS)
        )
    pr07 = report["pr07"]
    lines.append("")
    lines.append("## PR-07 check")
    lines.append("")
    lines.append(
        f"- English Recall@5 = {pr07['en_recall@5']:.3f} (target ≥ {TARGET_RECALL_AT_5}): "
        f"{'PASS' if pr07['en_target_met'] else 'FAIL'}"
    )
    lines.append(
        f"- Gap vs English: Urdu {pr07['gap_points']['ur']:.1f} pts, "
        f"Roman-Urdu {pr07['gap_points']['roman_ur']:.1f} pts "
        f"(target ≤ {TARGET_MAX_GAP_POINTS:.0f}): "
        f"{'PASS' if pr07['gap_target_met'] else 'FAIL'}"
    )
    scope = report["scope"]
    lines.append("")
    lines.append("## FR-5.7 scope threshold")
    lines.append("")
    lines.append(
        f"Configured `RETRIEVE_SCORE_THRESHOLD` = {scope['configured_threshold']}, "
        f"recommended = {scope['recommended_threshold']}"
    )
    lines.append("")
    lines.append(
        "| Language | in-scope best_score (min / p10 / median) | "
        "out-of-scope (median / p90 / max) | accept / reject @configured | "
        "accept / reject @recommended |"
    )
    lines.append("| :--- | :---: | :---: | :---: | :---: |")
    for lang in LANGS:
        din = scope["in_scope_score_dist"][lang]
        dout = scope["out_scope_score_dist"][lang]
        c = scope["at_configured"][lang]
        r = scope["at_recommended"][lang]
        lines.append(
            f"| {LANG_LABELS[lang]} | {din['min']:.4f} / {din['p10']:.3f} / {din['median']:.3f} | "
            f"{dout['median']:.4f} / {dout['p90']:.4f} / {dout['max']:.4f} | "
            f"{c['in_scope_accept']:.2f} / {c['out_scope_reject']:.2f} | "
            f"{r['in_scope_accept']:.2f} / {r['out_scope_reject']:.2f} |"
        )
    lat = report["latency_ms"]
    lines.append("")
    lines.append("## Latency (CPU)")
    lines.append("")
    lines.append(
        f"- `/embed` single query p50 {lat['embed_query']['p50']} ms, "
        f"p95 {lat['embed_query']['p95']} ms"
    )
    lines.append(
        f"- `/retrieve` (≤{report['settings']['per_modality'] * 2} candidates) "
        f"p50 {lat['retrieve']['p50']} ms, p95 {lat['retrieve']['p95']} ms"
    )
    lines.append(f"- `/parse` per pack (ms): {lat['parse_per_pack']}")
    lines.append(f"- `/embed` all passages per pack (ms): {lat['embed_passages_per_pack']}")
    misses = [q for q in report["per_query"] if q["metrics"]["rerank"]["hit@5"] == 0.0]
    if misses:
        lines.append("")
        lines.append(f"## Misses after re-ranking ({len(misses)})")
        lines.append("")
        for q in misses:
            lines.append(f"- {q['id']} [{q['lang']}] expected {q['expected']} got {q['reranked']}")
    return "\n".join(lines) + "\n"


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument(
        "--per-modality", type=int, default=20, help="keyword and dense candidates each"
    )
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--rrf-k", type=int, default=60)
    parser.add_argument("--format", choices=("pdf", "docx"), default="pdf", dest="doc_format")
    parser.add_argument("--limit", type=int, default=None, help="only the first N items per file")
    parser.add_argument("--timeout", type=float, default=300.0)
    parser.add_argument("--out-dir", type=Path, default=RESULTS_DIR)
    parser.add_argument(
        "--fail-on-target", action="store_true", help="exit 1 when PR-07 targets are not met"
    )
    parser.add_argument(
        "--from-json",
        type=Path,
        default=None,
        help="re-analyse a saved retrieval-eval-*.json without calling the service",
    )
    parser.add_argument(
        "--threshold", type=float, default=None, help="with --from-json: threshold to evaluate"
    )
    args = parser.parse_args(argv)

    if args.from_json is not None:
        previous = json.loads(args.from_json.read_text(encoding="utf-8"))
        report = rebuild_report(previous, threshold=args.threshold)
    else:
        import httpx

        with httpx.Client(base_url=args.base_url) as client:
            report = run_benchmark(
                client,
                per_modality=args.per_modality,
                top_k=args.top_k,
                rrf_k=args.rrf_k,
                doc_format=args.doc_format,
                limit=args.limit,
                timeout=args.timeout,
            )

    args.out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    json_path = args.out_dir / f"retrieval-eval-{stamp}.json"
    md_path = args.out_dir / f"retrieval-eval-{stamp}.md"
    markdown = render_markdown(report)
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(markdown, encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    print(markdown)
    print(f"Saved {json_path} and {md_path}")

    pr07 = report["pr07"]
    if args.fail_on_target and not (pr07["en_target_met"] and pr07["gap_target_met"]):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
