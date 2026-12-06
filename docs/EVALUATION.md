# SynapRule Retrieval Evaluation (RQ1 / RQ4, `PR-07`, `FR-5.7`)

> Run: 2026-12-06, live AI service in Docker (`python:3.11-slim`, CPU-only PyTorch 2.15, sentence-transformers 3.4.1)
> on the dev laptop (Docker: 8 logical CPUs, 7.7 GB RAM).
> Command: `python eval/run_retrieval_eval.py --base-url http://localhost:8000`. The scope section was re-analysed with
> `--from-json … --threshold 0.001`. Raw output is in `services/ai/eval/results/` (git-ignored).

## 1. Setup

| Item | Value |
| :--- | :--- |
| Corpora | Demo Bank AML/KYC pack, Demo Law Firm conflict-of-interest pack (PDF, **17 clauses each**) |
| Golden set | 60 query groups × EN / UR / Roman-Urdu = **180 queries** (`eval/*-golden-queries.json`) |
| Negative set | 12 off-topic questions × 3 languages × 2 packs = **72 queries** (`eval/out-of-scope-queries.json`) |
| Keyword stage | In-memory BM25 over `section_no || ' ' || body`, 'simple' tokenization, OR semantics (stands in for ADR-005 `tsvector`) |
| Dense stage | `intfloat/multilingual-e5-small` via `POST /embed`, cosine |
| Fusion + re-rank | `POST /retrieve`: RRF (`k = 60`) → `BAAI/bge-reranker-v2-m3` over ≤ 20 fused candidates, `top_k = 5` |

## 2. Retrieval quality

Recall@5 / Recall@3 / MRR, both packs combined:

| Stage | English | Urdu | Roman-Urdu |
| :--- | :---: | :---: | :---: |
| keyword (BM25) | 0.994 / 0.956 / 0.938 | 0.353 / 0.353 / 0.333 | 0.992 / 0.928 / 0.922 |
| dense (e5-small) | 0.986 / 0.953 / 0.927 | 0.969 / 0.925 / 0.882 | 0.978 / 0.969 / 0.939 |
| RRF | 1.000 / 0.978 / 0.928 | 0.978 / 0.928 / 0.880 | 0.992 / 0.978 / 0.938 |
| **re-ranked (final)** | **1.000 / 0.981 / 0.989** | **0.986 / 0.981 / 0.983** | **0.994 / 0.981 / 0.983** |

**PR-07:**
- English Recall@5 is 1.000 against a target of ≥ 0.85: **PASS**.
- The gap to English is 1.4 points for Urdu and 0.6 points for Roman-Urdu, against a target of ≤ 10: **PASS**.

Observations:
- Urdu-script queries get almost nothing from keyword search (0.35) because they share no tokens with English clauses.
  Dense retrieval and the re-ranker make up for this, so the hybrid design is doing its job for FR-1.5.
- The re-ranker mainly improves ordering. MRR rises from about 0.93 (RRF) to about 0.98–0.99.
- Partial misses: 3 of 180 queries retrieve only some of their expected clauses. Each is a multi-clause question:
  `DB-Q20` [ur], `DL-Q29` [ur] and `DL-Q30` [roman_ur].

## 3. Out-of-scope threshold (`FR-5.7`)

`in_scope = best_score >= RETRIEVE_SCORE_THRESHOLD`. Re-ranker `best_score` distributions:

| Language | in-scope min / p10 / median | out-of-scope median / p90 / max |
| :--- | :---: | :---: |
| English | 0.0195 / 0.490 / 0.973 | 0.0000 / 0.0001 / 0.0002 |
| Urdu | 0.0039 / 0.102 / 0.900 | 0.0000 / 0.0000 / 0.0003 |
| Roman-Urdu | 0.0017 / 0.016 / 0.373 | 0.0000 / 0.0000 / 0.0000 |

Accept rate for golden (in-scope) queries and reject rate for out-of-scope queries, by threshold:

| Threshold | EN accept | UR accept | Roman-UR accept | OOS reject |
| :---: | :---: | :---: | :---: | :---: |
| 0.0005 | 1.00 | 1.00 | 1.00 | 1.00 |
| **0.001** | **1.00** | **1.00** | **1.00** | **1.00** |
| 0.005 | 1.00 | 0.98 | 0.97 | 1.00 |
| 0.02 | 0.98 | 0.97 | 0.88 | 1.00 |
| 0.05 | 0.98 | 0.97 | 0.78 | 1.00 |
| 0.35 | 0.93 | 0.85 | 0.53 | 1.00 |
| 0.50 (old default) | 0.90 | 0.78 | 0.47 | 1.00 |

**Decision:** `RETRIEVE_SCORE_THRESHOLD` default changed from `0.50` to **`0.001`** (`services/ai/app/config.py`,
`docker-compose.yml`, `.env.example`). At 0.50, more than half of valid Roman-Urdu questions would have been declined.

Caveats:
- The margin is narrow. The worst off-topic query scored 0.0003 and the weakest valid query 0.0017. Re-tune whenever
  packs grow beyond 17 clauses or harder near-topic negatives are added; `--from-json` makes that cheap.
- The bge-reranker's raw sigmoid scores are **poorly calibrated for Roman-Urdu** (median 0.37 even when the right clause
  ranks first). SRDS Algorithm 2 uses `sRet = mean(top-3 re-ranker scores)`, which would push Roman-Urdu checks
  toward abstention. **Open item for `ConfidenceScorer` (Zain / Hamza):** calibrate `sRet` (for example per-language
  scaling or a logit-based score) before relying on it.

## 4. Latency and resources (CPU, warm)

| Operation | Result |
| :--- | :--- |
| `POST /embed`, 1 query | p50 32 ms, p95 43 ms |
| `POST /embed`, 17 clause passages | 0.8–1.0 s |
| `POST /parse`, one pack PDF/DOCX | 15–80 ms |
| `POST /retrieve`, 17 candidates (benchmark) | p50 **11.0 s**, p95 **12.3 s** |
| `POST /retrieve`, 5 / 8 / 12 real clause candidates | ~3.2 s / ~4.5 s / ~7.2 s |
| Container RAM with both models loaded | ~2.8 GiB |
| Image size | 2.26 GB (CPU-only torch) |
| Cold start (first call, weights already cached) | model load is several seconds; the **first ever** call also downloads ~2.8 GB into the `hf_cache` volume |

**⚠ PR-06 risk:** a full AI coaching check must finish within 3 s at p95. On this hardware the bge-reranker-v2-m3
cross-encoder costs about 0.5 s per candidate (XLM-R large, 568M parameters), so even 5 candidates use up the whole
budget. Things tested that do **not** solve it:
- changing torch threads or batch size: no gain;
- INT8 dynamic quantization: about 1.4× faster, but scores drift (an off-topic score rose from 0.0000 to 0.0006,
  which narrows the FR-5.7 margin), and `torch.ao.quantization` is deprecated.

The options (lower `RERANK_MAX_CANDIDATES`, a smaller multilingual re-ranker, or ONNX) need an ADR-007 decision.
