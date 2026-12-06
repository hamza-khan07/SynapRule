# Architecture Decision Records (ADR)

Reference specification: [`docs/srds/SynapRule-FinalSRDs.pdf`](srds/SynapRule-FinalSRDs.pdf) ([`SynapeRule-FinalSRDS.docx`](srds/SynapeRule-FinalSRDS.docx)).

## ADR-001: Node.js Runtime Version (`>=22` / Node 22 LTS)
- **Status**: Accepted
- **Context**: Initial project planning noted Node.js 20 LTS, which reaches end-of-life in April 2026 prior to final FYP defense. The current SRDS (`Table 2.2`, `Table 3.15`, `Table 5.2`, `Figure 5.2`) is aligned on **Node.js 22 LTS**.
- **Decision**: Standardize Docker images (`apps/api/Dockerfile`, `apps/web/Dockerfile`) on **Node.js 22 LTS** and configure `engines.node` in `package.json` as `">=22"` (supporting local Node 24+ development environments as well).
- **Consequences**: Security patches and modern native `fetch`/WebCrypto support remain active throughout FYP-I and FYP-II.

## ADR-002: Modular Monolith in `apps/api` & Governance-Owned LLM Adapters
- **Status**: Accepted
- **Context**: A two-developer team must deliver a 30% working demo quickly while keeping clear boundaries for future modules (e.g., Learning, Integrations, Knowledge Graph, Multimodal Evidence). Additionally, all LLM completions must obey central PII masking, budget ceilings, and logging.
- **Decision**: Implement `apps/api` as a **Modular Monolith** mirroring SRDS `Table 5.1` (`tenancy-identity`, `policy-management`, `rule-engine`, `coaching`, `oversight-audit`, `analytics-risk`, `ai-governance`, plus empty placeholders `learning` and `integration-notification`). Each module uses `routes -> controller -> service -> repository`, exports only via `index.ts`, never accesses another module's internals or tables directly, and communicates side effects via an in-process typed `DomainEventBus`. Per updated SRDS `Section 3.3.3`, `Table 5.1`, and `Table 5.2`, pluggable `LLMProvider` adapters (commercial LLM API and local Ollama `:11434`) live inside `ai-governance`, leaving `services/ai` (FastAPI) stateless with zero direct LLM calls.
- **Consequences**: Zero distributed-transaction overhead during demo/FYP delivery and unified AI governance across all language-model callers, while preserving clean seams to extract services later.

## ADR-003: Database-Enforced Tenant Isolation via `FORCE ROW LEVEL SECURITY`
- **Status**: Accepted
- **Context**: SRDS `FR-3.2`, `SE-03`, and `Section 5.3.1` mandate database-level tenant isolation without fragile parent-join RLS policies.
- **Decision**:
  1. Add `tenant_id` directly to every tenant-owned table (including child and join tables such as `document_version`, `clause`, `rule_version`, `rule_clause`, `coaching_check`, `flag`, `citation`, and `verdict`) and attach PostgreSQL `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` policies checking `tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid`.
  2. Separate DB roles: `migrator` (owner, used only for migrations/seeds/tamper test) and `app_user` (runtime API user, NOT owner and NOT superuser).
  3. Wrap runtime Prisma operations in a client extension transaction that executes `set_config('app.current_tenant', tenantId, true)` before running queries.
  4. Keep `role` as a global shared lookup table without `tenant_id`, seed a reserved `'platform'` system tenant for Platform Super Admin so `tenant_id` remains non-null everywhere, and use a constrained `SECURITY DEFINER` function `auth_lookup_user(p_email text)` (fixed `search_path`) for pre-auth login lookup.
- **Consequences**: Fast single-column RLS checks without join overhead and strong defense-in-depth against missing `WHERE tenant_id` clauses.

## ADR-004: Embedding Model Selection (`intfloat/multilingual-e5-small`, 384-dim)
- **Status**: Accepted
- **Context**: Earlier drafts showed `vector(768)`, whereas CPU-only demo constraints require fast local inference alongside Urdu / Roman-Urdu to English retrieval parity (`FR-1.5`, `PR-07`). The current SRDS (`Table 2.2`, `FR-1.3`, `FR-1.4`, `Table 3.15`, `Table 5.1`–`5.4`, `Figure 5.3`, `Figure 5.8`) specifies **384-dimensional** embeddings using `intfloat/multilingual-e5-small`.
- **Decision**: Standardize on **`intfloat/multilingual-e5-small`** producing **384-dimensional** normalized vectors (`Unsupported("vector(384)")` in Prisma) with mandatory `"query: "` and `"passage: "` prefixes in `services/ai`.
- **Consequences**: Lower RAM footprint and faster CPU embedding latency while preserving cross-lingual Urdu/Roman-Urdu retrieval quality.

## ADR-005: PostgreSQL Keyword Search via Generated `tsvector` (`'simple'`)
- **Status**: Accepted
- **Context**: SRDS `Table 1.2`, `FR-1.3`, `FR-1.4`, `Table 5.3`, `Table 5.4`, and `Figure 5.8` require combining PostgreSQL full-text keyword search over a generated `search_vector` (`tsvector`) column with `pgvector` dense cosine search. Pure English stemming (`'english'`) corrupts Roman Urdu, Urdu transliterations, and domain acronyms (e.g., `CNIC`, `IBAN`, `FATF`).
- **Decision**: Define `search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(section_no, '') || ' ' || body)) STORED` indexed with a `GIN` index on `clause`.
- **Consequences**: Zero external search engine needed; deterministic lexical matching for English, numeric clause IDs, and Roman-Urdu terms alongside `pgvector` cosine similarity.

## ADR-006: Per-Tenant Audit Ledger Chaining, Advisory Locking & Checkpoints (`Algorithm 3`)
- **Status**: Accepted
- **Context**: SRDS `FR-7.1`, `FR-7.2`, `FR-C.7`, `SE-07`, `Figure 5.5`, `Figure 5.9`, and `Algorithm 3` specify strict per-tenant monotonic sequencing, database immutability, PII redaction, and periodic Merkle checkpoints.
- **Decision**:
  1. Key `ledger_entry` by composite `PK (tenant_id, seq)` (starting at `1` per tenant), allow nullable `actor_user_id` (`NULL` for system events), and store redacted `payload jsonb` alongside `payload_hash`.
  2. Serialize concurrent appends per tenant using `pg_advisory_xact_lock(hash(tenant.id))` inside a transaction running as `app_user` (`SELECT, INSERT` privileges only, reinforced by a `BEFORE UPDATE OR DELETE` trigger), hashing `SHA256(prev || tenant.id || seq || eventType || payloadHash || timestampUTC)`.
  3. Store a `ledger_checkpoint(tenant_id, up_to_seq, merkle_root)` (`PK (tenant_id, up_to_seq)`) every `1,000` entries per tenant and verify both entry chains and checkpoint Merkle roots via `GET /api/v1/audit/ledger/verify`.
- **Consequences**: Prevents cross-tenant lock contention while guaranteeing deterministic per-tenant tamper detection and efficient range/checkpoint verification.

## ADR-007: Multilingual Cross-Encoder Re-Ranker Selection (`BAAI/bge-reranker-v2-m3`)
- **Status**: Accepted
- **Context**: SRDS `FR-1.4`, `FR-1.5`, `FR-5.7`, `PR-07`, and `Algorithm 2` require fusing `tsvector` (`'simple'`) keyword ranks and `pgvector` cosine similarity ranks via Reciprocal Rank Fusion (RRF), re-ranking candidates with a multilingual cross-encoder outputting `0..1` scores (`sRet` in `Algorithm 2`), and determining an `in_scope` boolean against a configurable relevance threshold. Because the SRDS specifies `intfloat/multilingual-e5-small` for embeddings (`ADR-004`) without naming a specific re-ranker model, and CPU-only hosting (`Table 2.2`, `4 vCPU / 8 GB RAM`) must still keep Urdu/Roman-Urdu `Recall@5` within 10 points of English (`PR-07`), a multilingual CPU-compatible cross-encoder decision is needed. *(Recorded as `ADR-007` so existing `ADR-006` for Audit Ledger Chaining remains unchanged.)*
- **Decision**:
  1. Standardize on **`BAAI/bge-reranker-v2-m3`** (~`568M` params, `~2.27 GB` FP32, `8,192` token window, native support for 100+ languages explicitly including **Urdu**) loaded lazily on CPU via `sentence_transformers.CrossEncoder` (`trust_remote_code=False`, configurable via `RERANK_MODEL` in `services/ai/app/config.py`).
  2. Fuse keyword and vector candidate ranks with RRF (`1 / (rrf_k + rank)`, default `RRF_K = 60`), cap CPU cross-encoder evaluation to the top `RERANK_MAX_CANDIDATES` (`default = 20`) fused items, and use `CrossEncoder`'s default sigmoid activation (`0.0..1.0`) so returned scores feed directly into `Algorithm 2` and the configurable `FR-5.7` out-of-scope check (`RETRIEVE_SCORE_THRESHOLD`, default `0.50`).
- **Consequences**: Maximizes English, Urdu, and Roman-Urdu re-ranking parity (`PR-07`) without custom Hub remote code execution (`trust_remote_code=False`), while bounding CPU inference work via RRF pre-filtering and allowing environment-level override (`RERANK_MODEL`) to a smaller model such as `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` (~`471 MB`) if memory is constrained.
- **Update (2026-12-06, live benchmark, [`docs/EVALUATION.md`](EVALUATION.md))**: Recall@5 is EN 1.000, UR 0.986 and Roman-Urdu 0.994 (`PR-07` pass). Raw scores are poorly calibrated for Roman-Urdu (median 0.37), so the `RETRIEVE_SCORE_THRESHOLD` default changed from `0.50` to **`0.001`**: off-topic queries score ≤ 0.0003 and valid queries ≥ 0.0017. **Open**: CPU latency is ~0.5 s per candidate (~11 s for 17 candidates), which conflicts with `PR-06` (3 s p95). Lowering `RERANK_MAX_CANDIDATES` or switching to a smaller re-ranker is pending a decision.
- **Update 2 (2026-12-07)**: Decision taken: `RERANK_MAX_CANDIDATES` default lowered from `20` to **`5`** (the re-rank pool is `max(RERANK_MAX_CANDIDATES, top_k)`). On the live re-run, Recall@5 is EN 1.000, UR 0.978 and Roman-Urdu 0.992 (`PR-07` still passes), and `/retrieve` is p50 3.15 s / p95 4.0 s instead of ~11 s. One valid Roman-Urdu query now scores 0.0009, so `RETRIEVE_SCORE_THRESHOLD` moved from `0.001` to **`0.0005`** (off-topic max 0.0003). `PR-06` (3 s p95) is still not met on CPU; a smaller re-ranker or ONNX remains the next option.
- **Update 3 (2026-12-07)**: Default re-ranker switched to **`cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`** (multilingual MiniLM, 118M params, ~470 MB, no remote code), with `RERANK_MAX_CANDIDATES = 5` and `RETRIEVE_SCORE_THRESHOLD` **`0.05`**. Live benchmark ([`EVALUATION.md`](EVALUATION.md) §5): Recall@5 EN 1.000 / UR 0.978 / Roman-Urdu 0.992 (`PR-07` pass), `/retrieve` p95 0.42 s (bge: 4.0 s), container RAM ~1 GiB (bge: ~2.8 GiB). Accepted costs: MRR about 0.02 lower, and ~3% of valid Urdu/Roman-Urdu questions fall below the scope threshold because valid and off-topic scores overlap (max off-topic 0.035). The model ships an Identity activation, so `_load_cross_encoder` now forces a sigmoid for every model. `BAAI/bge-reranker-v2-m3` remains selectable via `RERANK_MODEL` (needs threshold ~0.0005).
