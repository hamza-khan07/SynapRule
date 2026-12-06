# SynapRule Retrieval Evaluation (RQ1 / RQ4, `PR-07`, `FR-5.7`)

> Latest run: 2026-12-06, live AI service in Docker (`python:3.11-slim`, CPU-only PyTorch 2.15,
> sentence-transformers 3.4.1) on the dev laptop (Docker: 8 logical CPUs, 7.7 GB RAM), with
> **`RERANK_MAX_CANDIDATES = 5`**.
> Command: `python eval/run_retrieval_eval.py --base-url http://localhost:8000`. The scope section was
> re-analysed with `--from-json … --threshold 0.0005`. Raw output is in `services/ai/eval/results/` (git-ignored).
> An earlier run the same day used `RERANK_MAX_CANDIDATES = 20`; it is shown for comparison where useful.

## 1. Setup

| Item | Value |
| :--- | :--- |
| Corpora | Demo Bank AML/KYC pack, Demo Law Firm conflict-of-interest pack (PDF, **17 clauses each**) |
| Golden set | 60 query groups × EN / UR / Roman-Urdu = **180 queries** (`eval/*-golden-queries.json`) |
| Negative set | 12 off-topic questions × 3 languages × 2 packs = **72 queries** (`eval/out-of-scope-queries.json`) |
| Keyword stage | In-memory BM25 over `section_no || ' ' || body`, 'simple' tokenization, OR semantics (stands in for ADR-005 `tsvector`) |
| Dense stage | `intfloat/multilingual-e5-small` via `POST /embed`, cosine |
| Fusion + re-rank | `POST /retrieve`: RRF (`k = 60`) → `BAAI/bge-reranker-v2-m3` over the **top 5** fused candidates, `top_k = 5` |

## 2. Retrieval quality

Recall@5 / Recall@3 / MRR, both packs combined:

| Stage | English | Urdu | Roman-Urdu |
| :--- | :---: | :---: | :---: |
| keyword (BM25) | 0.994 / 0.956 / 0.938 | 0.353 / 0.353 / 0.333 | 0.992 / 0.928 / 0.922 |
| dense (e5-small) | 0.986 / 0.953 / 0.927 | 0.969 / 0.925 / 0.882 | 0.978 / 0.969 / 0.939 |
| RRF | 1.000 / 0.978 / 0.928 | 0.978 / 0.928 / 0.880 | 0.992 / 0.978 / 0.938 |
| **re-ranked, 5 candidates (current)** | **1.000 / 0.986 / 0.989** | **0.978 / 0.972 / 0.983** | **0.992 / 0.981 / 0.992** |
| re-ranked, 20 candidates (earlier run) | 1.000 / 0.981 / 0.989 | 0.986 / 0.981 / 0.983 | 0.994 / 0.981 / 0.983 |

**PR-07:**
- English Recall@5 is 1.000 against a target of ≥ 0.85: **PASS**.
- The gap to English is 2.2 points for Urdu and 0.8 points for Roman-Urdu, against a target of ≤ 10: **PASS**.

Observations:
- Urdu-script queries get almost nothing from keyword search (0.35) because they share no tokens with English clauses.
  Dense retrieval and the re-ranker make up for this, so the hybrid design is doing its job for FR-1.5.
- With 5 candidates, the re-ranker can only reorder the RRF top 5, so final Recall@5 equals RRF Recall@5. The cost is
  under one point of Urdu recall (0.986 → 0.978). Ordering still improves: MRR rises from about 0.93 (RRF) to 0.98–0.99.
- Partial misses are multi-clause questions where only one expected clause makes the top 5, for example `DB-Q30`
  [ur, roman_ur] and `DB-Q20` [ur].

## 3. Out-of-scope threshold (`FR-5.7`)

`in_scope = best_score >= RETRIEVE_SCORE_THRESHOLD`. Re-ranker `best_score` distributions (5-candidate run):

| Language | in-scope min / p10 / median | out-of-scope median / p90 / max |
| :--- | :---: | :---: |
| English | 0.0195 / 0.490 / 0.973 | 0.0000 / 0.0001 / 0.0002 |
| Urdu | 0.0039 / 0.102 / 0.900 | 0.0000 / 0.0000 / 0.0003 |
| Roman-Urdu | 0.0009 / 0.016 / 0.373 | 0.0000 / 0.0000 / 0.0000 |

Golden-query accept rate (all languages) and out-of-scope reject rate, by threshold:

| Threshold | Golden accept | OOS reject |
| :---: | :---: | :---: |
| **0.0005** | **1.000** | **1.00** |
| 0.001 (previous default) | 0.994 | 1.00 |
| 0.005 | 0.978 | 1.00 |
| 0.02 | 0.944 | 1.00 |
| 0.05 | 0.911 | 1.00 |
| 0.35 | 0.772 | 1.00 |
| 0.50 (original default) | 0.717 | 1.00 |

**Decision:** `RETRIEVE_SCORE_THRESHOLD` default is now **`0.0005`** (`services/ai/app/config.py`, `docker-compose.yml`,
`.env.example`). It was first lowered from `0.50` to `0.001` on the 20-candidate run. With 5 candidates, one valid
Roman-Urdu query (`DB-Q30`) scores 0.0009, so 0.001 would decline it. At the original 0.50, more than a quarter of
all valid questions, and more than half of Roman-Urdu ones, would be declined.

Caveats:
- The margin is very narrow: the worst off-topic query scored 0.0003 and the weakest valid query 0.0009. Re-tune
  whenever packs grow beyond 17 clauses or harder near-topic negatives are added; `--from-json` makes that cheap.
- The bge-reranker's raw sigmoid scores are **poorly calibrated for Roman-Urdu** (median 0.37 even when the right clause
  ranks first). SRDS Algorithm 2 uses `sRet = mean(top-3 re-ranker scores)`, which would push Roman-Urdu checks
  toward abstention. **Open item for `ConfidenceScorer` (Zain / Hamza):** calibrate `sRet` (for example per-language
  scaling or a logit-based score) before relying on it.

## 4. Latency and resources (CPU, warm)

| Operation | Result |
| :--- | :--- |
| `POST /embed`, 1 query | p50 33 ms, p95 50 ms |
| `POST /embed`, 17 clause passages | 0.8–1.0 s warm (the first call after a restart includes model load) |
| `POST /parse`, one pack PDF/DOCX | 15–80 ms |
| **`POST /retrieve`, 5 re-ranked (current default)** | p50 **3.15 s**, p95 **4.0 s** |
| `POST /retrieve`, 17 re-ranked (earlier run) | p50 11.0 s, p95 12.3 s |
| `POST /retrieve`, 8 re-ranked (`top_k = 8`, coaching) | ~4.5 s |
| Container RAM with both models loaded | ~2.8 GiB |
| Image size | 2.26 GB (CPU-only torch) |
| Cold start (first call, weights already cached) | model load is several seconds; the **first ever** call also downloads ~2.8 GB into the `hf_cache` volume |

**⚠ PR-06 still at risk:** a full AI coaching check must finish within 3 s at p95. With 5 candidates, `/retrieve` alone
improved from 11 s to p50 3.15 s / p95 4.0 s, but it is still above budget, and the rest of the check (DB search, LLM)
comes on top. The re-rank pool is `max(RERANK_MAX_CANDIDATES, top_k)`, so coaching with `k = 8` re-ranks 8
candidates (~4.5 s). bge-reranker-v2-m3 (XLM-R large, 568M parameters) costs about 0.5–0.6 s per candidate here.
Things tested that do **not** solve it:
- changing torch threads or batch size: no gain;
- INT8 dynamic quantization: about 1.4× faster, but scores drift (an off-topic score rose from 0.0000 to 0.0006,
  which would break the 0.0005 threshold), and `torch.ao.quantization` is deprecated.

Remaining options: a smaller multilingual re-ranker, ONNX Runtime, or faster deployment hardware. The SRDS target
hardware (4 vCPU) is not faster than this laptop.
