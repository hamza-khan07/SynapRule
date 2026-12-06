# SynapRule AI Service (`services/ai`)

Stateless FastAPI service (Python 3.11, CPU only). It handles policy parsing, multilingual embeddings and
hybrid-retrieval re-ranking. **It holds no tenant data and never touches PostgreSQL**: `apps/api` stores
clauses and vectors and runs the keyword and vector searches, then sends the candidates here.

> **Integration rule (AGENTS.md §5.3):** only the `ai-governance` module of `apps/api` may call this
> service, through its `AiServiceClient`. No other module calls it directly.

| | |
| :--- | :--- |
| Base URL inside Docker | `http://ai:8000` (env `AI_SERVICE_URL`) |
| Base URL on the host | `http://localhost:8000` |
| OpenAPI / Swagger | `GET /openapi.json`, `GET /docs` |
| Embedding model | `intfloat/multilingual-e5-small`, 384-dim, L2-normalized (ADR-004) |
| Re-ranker | `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`, sigmoid score `0..1` (ADR-007, update 3) |

Models load lazily on the **first** `/embed` or `/retrieve` call, which is a cold start (see
[Latency](#latency-cpu)). `apps/api` should call each endpoint once at startup to warm it up and use a
generous client timeout (60 s) for the first request.

---

## `GET /health`

Liveness check. It does not load any model.

```json
200 OK
{
  "status": "ok",
  "service": "synaprule-ai",
  "version": "0.1.0",
  "embedding_model": "intfloat/multilingual-e5-small",
  "embedding_dim": 384,
  "rerank_model": "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1",
  "retrieve_score_threshold": 0.05
}
```

---

## `POST /parse` — FR-1.1 / FR-1.2 (UC-05)

Request: `multipart/form-data` with a single field `file` (`.pdf` or `.docx`, at most `MAX_UPLOAD_BYTES` = 50 MB).
`Content-Type` may be the real MIME type or `application/octet-stream`; the file extension decides the kind.

```bash
curl -F "file=@policy.pdf;type=application/pdf" http://localhost:8000/parse
```

```json
200 OK
{
  "filename": "policy.pdf",
  "content_type": "pdf",
  "page_count": 3,
  "clause_count": 17,
  "clauses": [
    { "section_no": "2.1", "heading": "Customer Identification",
      "body": "Staff must verify the original CNIC ...", "order": 4 }
  ]
}
```

- `section_no` is the citation key (`"1"`, `"2.1"`, `"3.4.1"`). It is `""` only for unnumbered headed sections.
- `order` is 1-based document order. Store it so citations can be shown in sequence.
- DOCX tables are kept: each row becomes one body line with cells joined by `" | "`.

| Status | When | `detail` example |
| :--- | :--- | :--- |
| `413` | file larger than `MAX_UPLOAD_BYTES` | `File exceeds maximum allowed size of 50 MB.` |
| `415` | extension not `.pdf` / `.docx`, or MIME type contradicts it | `Unsupported file type '.txt'. ...` |
| `422` | empty, corrupt or spoofed file, no extractable clauses, or missing `file` field | `Invalid DOCX file: expected OpenXML archive.` |

Map these onto `policy_document.status = FAILED` with the `detail` text as the error (FR-1.8).

---

## `POST /embed` — FR-1.3 / FR-1.5

```json
{ "texts": ["2.1 Customer Identification\nStaff must verify ..."], "input_type": "passage" }
```

- `input_type`: `"passage"` for clauses at ingestion, `"query"` for user or search text. The service adds the
  mandatory E5 `"passage: "` / `"query: "` prefix itself, so **do not add it yourself**.
- `texts`: 1–256 non-blank strings per call. Batch larger documents.
- **Passage text convention** (used by the benchmark and the re-ranker):
  `"{section_no} {heading}\n{body}"`, dropping the empty parts. Embed every clause the same way.

```json
200 OK
{ "embeddings": [[0.0123, -0.0456, "... 384 floats ..."]], "model": "intfloat/multilingual-e5-small",
  "dimension": 384, "count": 1 }
```

Store the vectors in `clause.embedding vector(384)`. They are unit length, so cosine distance (`<=>`) is
the right operator.

| Status | When |
| :--- | :--- |
| `422` | empty `texts`, a blank entry, more than 256 texts, bad `input_type` |
| `500` | model returned the wrong dimension (configuration error) |

---

## `POST /retrieve` — FR-1.4 / FR-1.5 / FR-5.7

`apps/api` sends the tenant's **keyword** candidates and **vector** candidates (around 20 of each) for one
query. The service fuses them with Reciprocal Rank Fusion (`1/(60+rank)`), re-ranks the top
`RERANK_MAX_CANDIDATES` (5) with the cross-encoder and decides `in_scope`. The re-rank pool is
`max(RERANK_MAX_CANDIDATES, top_k)`, so a coaching call with `top_k = 8` re-ranks 8 candidates and takes longer.

```json
{
  "query": "naye customer ka CNIC kaise verify karna hai?",
  "candidates": [
    { "clause_id": "7f3c...uuid", "section_no": "2.1", "heading": "Customer Identification",
      "body": "Staff must verify ...", "keyword_rank": 3, "vector_rank": 1 },
    { "clause_id": "a91e...uuid", "section_no": "5.2", "heading": "", "body": "...",
      "vector_rank": 2 }
  ],
  "top_k": 5,
  "score_threshold": null
}
```

- Each candidate needs `clause_id` and `body` (non-blank) and **at least one** of `keyword_rank` / `vector_rank` (1-based).
  If one clause comes from both searches, send it once with both ranks. Duplicates are merged anyway, keeping the best rank.
- `top_k` is 1–50 (default `RETRIEVE_TOP_K` = 5; use `k = 8` for coaching checks, per SRDS Algorithm 1).
  `score_threshold` is 0–1 (default `RETRIEVE_SCORE_THRESHOLD`). Pass the tenant's own value here if it has one.
- `candidates` may be empty. The response is then `in_scope: false`, `count: 0`.

```json
200 OK
{
  "query": "naye customer ka CNIC kaise verify karna hai?",
  "results": [
    { "clause_id": "7f3c...uuid", "section_no": "2.1", "heading": "Customer Identification",
      "body": "Staff must verify ...", "score": 0.9312, "rrf_score": 0.0325,
      "keyword_rank": 3, "vector_rank": 1, "rank": 1 }
  ],
  "count": 1,
  "top_k": 5,
  "in_scope": true,
  "best_score": 0.9312,
  "threshold": 0.05,
  "model": "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"
}
```

- `results[].score` is the cross-encoder relevance (`0..1`). Use the mean of the top-3 cited scores as `sRet` in SRDS Algorithm 2.
- `in_scope = best_score >= threshold`. When it is `false`, Ask the Policy must politely decline (FR-5.7, UC-12 ext. 4a).
- The default threshold is **0.05**. Off-topic questions score at most 0.035, so all of them are declined, but about 3%
  of valid Urdu / Roman-Urdu questions (mostly multi-clause ones) also fall below 0.05. See
  [`docs/EVALUATION.md`](../../docs/EVALUATION.md) §5. **Re-tune the threshold whenever `RERANK_MODEL` changes**: score
  scales differ a lot between models (bge-reranker-v2-m3 needs about 0.0005).
- Scores are reasonably calibrated across languages (median best score: EN 0.999, UR 0.888, Roman-Urdu 0.878), but
  check the `sRet` thresholds of Algorithm 2 against real data before relying on them.

| Status | When |
| :--- | :--- |
| `422` | blank `query`, candidate without any rank, rank < 1, more than 500 candidates, `top_k`/`score_threshold` out of range |
| `500` | re-ranker produced an invalid score (model or configuration error) |

### Candidate SQL for `apps/api` (sketch)

The tenant is enforced by RLS, so no `WHERE tenant_id` clause is needed. Use **OR** semantics for keywords:
`plainto_tsquery` alone ANDs every word, and a full natural-language question then matches almost nothing.

```sql
-- keyword candidates (ADR-005 generated column clause.search_vector)
WITH q AS (
  SELECT to_tsquery('simple', replace(plainto_tsquery('simple', $1)::text, ' & ', ' | ')) AS tsq
)
SELECT c.id, c.section_no, c.heading, c.body,
       row_number() OVER (ORDER BY ts_rank_cd(c.search_vector, q.tsq) DESC) AS keyword_rank
FROM clause c, q
WHERE c.search_vector @@ q.tsq AND c.policy_pack_id = $2
ORDER BY keyword_rank
LIMIT 20;

-- vector candidates ($3 = POST /embed with input_type "query")
SELECT c.id, c.section_no, c.heading, c.body,
       row_number() OVER (ORDER BY c.embedding <=> $3::vector) AS vector_rank
FROM clause c
WHERE c.policy_pack_id = $2
ORDER BY vector_rank
LIMIT 20;
```

---

## Latency (CPU)

Measured warm in Docker on the dev laptop (details in [`docs/EVALUATION.md`](../../docs/EVALUATION.md) §4):

| Call | Typical time |
| :--- | :--- |
| `/health` | a few ms |
| `/parse`, one policy pack | 15–80 ms |
| `/embed`, 1 query / 17 passages | ~30 ms / ~1 s |
| `/retrieve`, default (5 re-ranked) | p50 ~0.32 s, p95 ~0.42 s |
| `/retrieve`, 20 re-ranked | p50 ~1.1 s, p95 ~1.2 s (so `top_k = 8` stays under that) |
| First call after container start | model load of several seconds; the very first run also downloads ~0.95 GB of weights |

Container RAM is ~1 GiB with both models loaded. `/retrieve` fits the PR-06 budget (3 s p95) with room for the DB
search and the LLM step. Still set the `apps/api` client timeout to
at least 30 s and do not call it on the rule-only path (SRDS Algorithm 1, step 3).

## Configuration (env)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `EMBEDDING_MODEL` / `EMBEDDING_DIM` | `intfloat/multilingual-e5-small` / `384` | embedding model |
| `EMBEDDING_BATCH_SIZE` | `32` | encode batch size |
| `RERANK_MODEL` | `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` | cross-encoder (ADR-007); `BAAI/bge-reranker-v2-m3` is the slower, more precise option |
| `RERANK_BATCH_SIZE` | `16` | cross-encoder batch size |
| `RRF_K` | `60` | RRF constant |
| `RERANK_MAX_CANDIDATES` | `5` | fused candidates sent to the cross-encoder (never fewer than `top_k`) |
| `RETRIEVE_TOP_K` | `5` | default `top_k` |
| `RETRIEVE_SCORE_THRESHOLD` | `0.05` | default FR-5.7 scope threshold (tuned, see docs/EVALUATION.md) |
| `MAX_UPLOAD_BYTES` | `52428800` | `/parse` upload limit (50 MB) |

## Development

```bash
cd services/ai
python -m venv .venv && .venv/Scripts/pip install -e ".[dev]"   # Linux/macOS: .venv/bin/pip
.venv/Scripts/python -m pytest          # unit + pipeline tests (fake models, no downloads)
.venv/Scripts/python -m ruff check . && .venv/Scripts/python -m ruff format --check .
```

Run it with the real models in Docker. The first start downloads about 0.95 GB of weights into the `hf_cache` volume.

```bash
docker compose up -d --build ai
curl http://localhost:8000/health
```

## Retrieval benchmark (RQ1 / RQ4, PR-07)

```bash
docker compose up -d ai
.venv/Scripts/python eval/run_retrieval_eval.py --base-url http://localhost:8000
```

The runner parses both demo Policy Packs and runs 180 golden queries (EN / UR / Roman-Urdu) plus the
FR-5.7 out-of-scope set. Keyword (BM25, 'simple') and dense (e5) search run in memory to stand in for
PostgreSQL. It reports Recall@3/5, Hit@5 and MRR for each stage and language, checks PR-07, sweeps the
scope threshold and records CPU latency. Output goes to `eval/results/` (git-ignored); the latest
summary is kept in [`docs/EVALUATION.md`](../../docs/EVALUATION.md).
