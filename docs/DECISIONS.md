# Architecture Decision Records (ADR)

## ADR-001: Node.js Runtime Version (`>=22` / Node 22 LTS)
- **Status**: Accepted
- **Context**: The SRDS (Table 2.2 / Table 3.15) specifies Node.js 20 LTS. Node.js 20 reaches end-of-life in April 2026, prior to final project completion and defense.
- **Decision**: Standardize Docker images (`apps/api/Dockerfile`, `apps/web/Dockerfile`) on **Node.js 22 LTS** and configure `engines.node` in `package.json` as `">=22"` (supporting local Node 24+ development environments as well).
- **Consequences**: Security patches and modern native `fetch`/WebCrypto support remain active throughout FYP-I and FYP-II.

## ADR-002: Modular Monolith in `apps/api`
- **Status**: Accepted
- **Context**: A two-developer team must deliver a 30% working demo quickly while keeping clear boundaries for future modules (e.g., Learning, Integrations, Knowledge Graph, Multimodal Evidence).
- **Decision**: Implement `apps/api` as a **Modular Monolith** mirroring SRDS Table 5.1 (`tenancy-identity`, `policy-management`, `rule-engine`, `coaching`, `oversight-audit`, `analytics-risk`, `ai-governance`, plus empty placeholders `learning` and `integration-notification`). Each module uses `routes -> controller -> service -> repository`, exports only via `index.ts`, never accesses another module's internals or tables directly, and communicates side effects via an in-process typed `DomainEventBus`.
- **Consequences**: Zero distributed-transaction overhead during demo/FYP delivery while preserving clean seams to extract services later if needed.

## ADR-003: Database-Enforced Tenant Isolation via `FORCE ROW LEVEL SECURITY`
- **Status**: Accepted
- **Context**: SRDS `FR-3.2` and `SE-03` mandate database-level tenant isolation (not application-only filtering). Child tables in the ERD (`policy_document`, `clause`, `flag`, etc.) originally implied indirect tenant ownership via parent joins.
- **Decision**:
  1. Add `tenant_id` directly to every tenant-owned table (including child tables) and attach PostgreSQL `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` policies checking `tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid`.
  2. Separate DB roles: `migrator` (owner, used only for migrations/seeds/tamper test) and `app_user` (runtime API user, NOT owner and NOT superuser).
  3. Wrap runtime Prisma operations in a client extension transaction that executes `set_config('app.current_tenant', tenantId, true)` before running queries.
  4. Seed a dedicated `'platform'` system tenant for Platform Super Admin so `tenant_id` remains non-null everywhere, and provide a restricted `SECURITY DEFINER` `auth_lookup_user(p_email text)` function (fixed `search_path`) for pre-auth login lookup.
- **Consequences**: Fast single-column RLS checks without join overhead and strong defense-in-depth against missing `WHERE tenant_id` clauses.

## ADR-004: Embedding Model Selection (`intfloat/multilingual-e5-small`, 384-dim)
- **Status**: Accepted
- **Context**: SRDS Figure 5.8 depicts `clause.embedding vector(768)` (e.g., base-sized models), whereas CPU-only demo constraints require fast local inference and Urdu / Roman-Urdu to English retrieval parity (`FR-1.5`, `PR-07`).
- **Decision**: Standardize on **`intfloat/multilingual-e5-small`** producing **384-dimensional** normalized vectors (`Unsupported("vector(384)")` in Prisma) with mandatory `"query: "` and `"passage: "` prefixes in `services/ai`.
- **Consequences**: Lower RAM footprint and faster CPU embedding latency while preserving cross-lingual Urdu/Roman-Urdu retrieval quality.

## ADR-005: PostgreSQL Keyword Search via Generated `tsvector` (`'simple'`)
- **Status**: Accepted
- **Context**: SRDS `FR-1.3` and `FR-1.4` require combining keyword search and dense vector search (hybrid retrieval). Pure English stemming (`'english'`) corrupts Roman Urdu, Urdu transliterations, and domain acronyms (e.g., `CNIC`, `IBAN`, `FATF`).
- **Decision**: Add a PostgreSQL stored generated column `search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(section_no, '') || ' ' || body)) STORED` indexed with a `GIN` index on `clause`.
- **Consequences**: Zero external search engine needed; deterministic lexical matching for English, numeric clause IDs, and Roman-Urdu terms alongside `pgvector` cosine similarity.
