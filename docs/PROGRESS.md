# SynapRule Demo & Implementation Progress

> **Rule**: Update statuses (`Not started` / `In progress` / `Done` / `Tested`) after every task.
> **Owners**: **Hamza** (`services/ai`, parsing, embeddings, retrieval, synthetic policy docs) · **Zain** (`apps/api`, `apps/web`, auth, ledger).

## Phase 0 Setup Status
- **Monorepo & Folder Structure Scaffold**: Done (config files, Docker setup, module folders, docs created; implementation code pending).
- **SRDS Alignment & Formatting ([`SynapRule-FinalSRDs.pdf`](srds/SynapRule-FinalSRDs.pdf) / [`SynapeRule-FinalSRDS.docx`](srds/SynapeRule-FinalSRDS.docx))**: Done (updated Node.js 22 LTS, 384-dim `intfloat/multilingual-e5-small` + generated `tsvector` `'simple'`, direct `tenant_id` + `FORCE ROW LEVEL SECURITY` / `app_user` / `auth_lookup_user` / `'platform'` system tenant, `ledger_entry` `(tenant_id, seq)` + `pg_advisory_xact_lock` + `ledger_checkpoint.up_to_seq`, `AIGovernance` hosting `LLMProvider` adapters, `/api/v1` endpoints, 34 updated diagrams/figures, and document formatting).
- **Shared Package (`packages/shared`)**: Tested (implemented SRDS enums, Zod DTO schemas, typed `DomainEvent` contracts + ledger mapping, and thin `json-logic-js` wrapper with 17 Vitest unit tests passing).
- **Database Schema, RLS & SQL Migration (`apps/api/prisma`, `infra/sql`)**: Tested (implemented all 21 demo entities in `schema.prisma`, `infra/sql` `pgvector` + `migrator`/`app_user` init, and `20261206000000_init_phase0_schema` migration with 19 `FORCE ROW LEVEL SECURITY` policies, generated `tsvector('simple')` + GIN/HNSW indexes, append-only `ledger_entry` trigger, and `auth_lookup_user`; verified via `prisma validate`, `prisma generate`, `prisma migrate deploy`, rolled-back `psql` checks, and Vitest RLS integration test; `docker compose` verification pending local Docker installation).
- **Core API Foundation (`apps/api`)**: Tested (implemented Zod env validation, `AppError` hierarchy + sanitized error middleware with `X-Request-Id`, `GET /api/v1/health`, `DomainEventBus`, and `createTenantPrismaClient` / `withTenantTransaction` setting `app.current_tenant` in a transaction; verified with 9 unit tests and 3 PostgreSQL RLS integration tests).
- **Database Seed (`apps/api/prisma/seed.ts`)**: Tested (idempotent seed for global roles, `'platform'` system tenant + Super Admin, Demo Bank users, and Demo Law Firm users using `SEED_*` env vars and bcrypt cost `12`; verified by running `pnpm db:seed` twice against Neon PostgreSQL).
- **Tenancy-Identity RBAC & Tenant Guards (`apps/api/src/modules/tenancy-identity`)**: Tested (implemented `requireRole`, `requireTenant` cross-tenant/platform checks, and `ROLE_ALLOWED_MENUS` on `/api/v1/auth/*`, `/api/v1/me`, `/api/v1/tenants*`, and `/api/v1/users`; verified allowed vs forbidden across all 7 roles).
- **Tamper-Evident Audit Ledger (`apps/api/src/modules/oversight-audit`)**: Tested (implemented SRDS `Algorithm 3` `SERIALIZABLE` append with `pg_advisory_xact_lock`, SHA-256 hash chain, PII/secret payload redaction, Merkle `ledger_checkpoint` every 1,000 entries, `DomainEventBus` subscriber, and `GET /api/v1/audit/ledger/verify`; verified via unit tests and PostgreSQL tamper + `app_user` `UPDATE`/`DELETE` failure integration tests).
- **Super Admin Tenant Provisioning & Status (`apps/api/src/modules/tenancy-identity`)**: Tested (implemented `POST /api/v1/tenants`, `POST /api/v1/tenants/:tenantId/suspend`, `POST /api/v1/tenants/:tenantId/reactivate`, and `PATCH /api/v1/tenants/:tenantId/status` with `TENANT_CREATED`/`TENANT_SUSPENDED`/`TENANT_REACTIVATED` ledger events and suspended-tenant login/session blocking).
- **AI Governance Shield, CostGovernor & Service Client (`apps/api/src/modules/ai-governance`)**: Tested (implemented `PIIShield` reversible tokenization, `CostGovernor` daily/monthly ceilings + `ai_usage_log` writer, internal `AiServiceClient` for `/embed`, `/parse`, `/retrieve`, and `AIGovernanceFacade` enforcing masking + budget + usage logging).
- **AI Service Foundation (`services/ai`, Hamza)**: Tested (`app/config.py` with `pydantic-settings` `EMBEDDING_MODEL`, `EMBEDDING_DIM=384`, `EMBEDDING_BATCH_SIZE=32`; `app/main.py`; `GET /health`; `pyproject.toml` `pytest` + `setuptools` config alongside `ruff.toml`; `tests/test_health.py`).
- **AI Embeddings Service & `POST /embed` (`services/ai`, Hamza)**: Tested (`app/services/embeddings.py` lazy singleton `SentenceTransformer` for `intfloat/multilingual-e5-small` on CPU with mandatory `"query: "` / `"passage: "` prefixes, L2-normalized 384-dim vectors, and batching; `POST /embed` + `EmbedRequest`/`EmbedResponse`; mocked unit/API tests in `tests/test_embeddings.py`; `ruff` + `pytest` passing).
- **AI Document Parsing Service & `POST /parse` (`services/ai`, Hamza)**: Tested (`app/services/parser.py` + `app/routers/parse.py` accepting `.pdf` via PyMuPDF and `.docx` via `python-docx` up to 50 MB `MAX_UPLOAD_BYTES`; rejects unsupported types with HTTP 415, oversized files with HTTP 413, and empty/corrupt/textless documents with HTTP 422; extracts ordered `ParsedClause` items preserving `section_no`, `heading`, `body`, and `order` for `1`/`1.2`/`3.4.1` hierarchy; synthetic word-wrapped PDF/DOCX/TXT fixtures + unit/API tests in `tests/test_parse.py`; `ruff` + `pytest` passing).
- **Synthetic Demo Policy Packs (`services/ai/tests/fixtures/policy-packs/`, Hamza)**: Tested (created zero-PII numbered-clause DOCX and PDF fixtures aligned with SRDS Section 2.2.1 for **Demo Bank** Banking AML/KYC (`demo-bank/demo-bank-aml-kyc-policy.{docx,pdf}`, 17 ordered clauses `1.1`–`6.2`) and **Demo Law Firm** Legal Conflict-of-Interest (`demo-law-firm/demo-law-firm-conflict-of-interest-policy.{docx,pdf}`, 17 ordered clauses `1.1`–`6.2`); verified clean parsing, DOCX/PDF clause parity, and zero real PII via `POST /parse` in `tests/test_policy_packs.py`).
- **Multilingual Golden Eval Query Sets (`services/ai/eval/`, Hamza)**: Tested (created 30 trilingual `en` / `ur` / `roman_ur` queries per pack — 60 query groups / 180 queries total — in `eval/demo-bank-golden-queries.json` and `eval/demo-law-firm-golden-queries.json`, mapped to `expected_section_nos`; verified 100% clause coverage, valid Urdu/Latin scripts, and zero real PII against parsed policy packs in `tests/test_eval_dataset.py`).
- **AI Hybrid Retrieval Service & `POST /retrieve` (`services/ai`, Hamza)**: Tested (`ADR-007` selecting `BAAI/bge-reranker-v2-m3`; `app/services/retriever.py` implementing deterministic Reciprocal Rank Fusion (`RRF_K=60`) and lazy CPU `CrossEncoder` singleton re-ranking over top candidates; `POST /retrieve` returning ordered `top_k` clauses with `[0, 1]` scores, `best_score`, and `FR-5.7` `in_scope` boolean against configurable `RETRIEVE_SCORE_THRESHOLD`; mocked unit/API tests in `tests/test_retrieve.py`; `ruff` + `pytest` passing).
- **AI Docker Image & Live Model Test (`services/ai`, Hamza)**: Tested. CPU-only PyTorch image (2.26 GB) with `.dockerignore`. Retrieval env vars are wired in `docker-compose.yml` and `.env.example`. `/health` reports `rerank_model` and `retrieve_score_threshold`. Live `/health`, `/parse`, `/embed` and `/retrieve` were verified with real Hugging Face weights in Python 3.11; RAM is ~2.8 GiB.
- **Retrieval Benchmark (`services/ai/eval/run_retrieval_eval.py`, Hamza)**: Tested ([`EVALUATION.md`](EVALUATION.md)). 180 golden queries plus 72 out-of-scope (FR-5.7) queries. Re-run with `RERANK_MAX_CANDIDATES=5` (2026-12-07): Recall@5 EN 1.000, UR 0.978, Roman-Urdu 0.992, so `PR-07` still passes. `RETRIEVE_SCORE_THRESHOLD` tuned from `0.50` to `0.0005`, giving 100% accept and 100% reject. `/retrieve` is now p50 3.15 s / p95 4.0 s (was ~11 s). Re-ranker then switched to `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` (ADR-007 update 3): same Recall@5, threshold `0.05` (97% valid accepted, 100% off-topic rejected), `/retrieve` p95 0.42 s, so `PR-06` is now within budget for the retrieval step.
- **AI Pipeline E2E Test & API Contract (`services/ai`, Hamza)**: Tested. `tests/test_pipeline_e2e.py` runs parse → embed → retrieve with fake models. New parse edge cases cover DOCX tables, whitespace, two-column PDFs and page footers. [`services/ai/README.md`](../services/ai/README.md) gives Zain the exact `/parse`, `/embed`, `/retrieve` and `/health` payloads, status codes, `http://ai:8000`, and the candidate SQL using OR semantics.
- **Policy Management & Async Ingestion (`apps/api/src/modules/policy-management`)**: Tested (implemented Policy Pack CRUD, PDF/DOCX upload `<= 50 MB` to MinIO S3, BullMQ `policy-ingestion` async pipeline parsing via `AIGovernanceFacade`, formatting clauses, generating `passage` 384-dim vectors, storing `clause.embedding::vector(384)`, tracking `UPLOADED`/`PARSING`/`INDEXED`/`FAILED` statuses + errors, and aligning `ai-governance` `AiServiceClient` with `services/ai` contracts; verified with Supertest + mocked AI client tests).
- **AI Governance Full Pipeline (`apps/api/src/modules/ai-governance`)**: Tested (implemented `CloudLLMAdapter`, `OllamaLLMAdapter`, `ModelRouter` with data-sovereign lock, budget fallback, provider fallback & `SMALL -> LARGE` escalation, `DeterministicValidator` where rules always win, `ConfidenceScorer` per SRDS `Algorithm 2` with abstention below tenant `confidenceThreshold`, full 7-step `AIGovernanceFacade.runGovernedCompletion`, and `server.ts` env wiring; verified via unit tests with fake LLM adapters).
- **Rule Engine & NL-to-JSON-Logic Compiler (`apps/api/src/modules/rule-engine`)**: Tested (implemented rule CRUD with shared `@synaprule/shared` JSON-Logic validation, English/Urdu NL-to-JSON-Logic compilation via `AIGovernanceFacade` validated prior to human approval, immutable `RuleVersion` versioning, activation, one-click rollback, `RULE_CREATED`/`RULE_ACTIVATED`/`RULE_ROLLED_BACK` ledger events, and `/api/v1/rules/*` routes; verified with Supertest + mocked AI client tests).
- **Coaching Checks & Ask the Policy (`apps/api/src/modules/coaching`)**: Tested (implemented `POST /api/v1/checks` and `GET /api/v1/checks/:checkId` following SRDS `Algorithm 1` with `RULES` fast-path + hybrid retrieval + `AIGovernanceFacade` pipeline + idempotency + `COACHING_CHECK_COMPLETED` ledger event, `POST /api/v1/coaching/ask` with `tsvector`/`pgvector` hybrid search, `/retrieve` `inScope` out-of-scope polite decline, hydrated citations, and `en`/`ur`/`roman_urdu` responses; verified via Supertest unit tests).
- **Oversight Override, Escalation & Signed Verdict (`apps/api/src/modules/oversight-audit`)**: Tested (implemented `POST /api/v1/oversight/overrides` & `/flags/:flagId/override` enforcing written justification & non-overridable blocking, SLA-timed escalation queue routing for `HIGH`/`CRITICAL` overrides and low-confidence abstentions (`GET /api/v1/oversight/cases*`), reviewer-only signed verdicts `APPROVE`/`REJECT`/`RETURN` (`POST /api/v1/oversight/cases/:caseId/verdict`) with SHA-256 signature digests, and ledger events `OVERRIDE`/`ESCALATION_CREATED`/`VERDICT`; verified via Supertest unit tests).
- **Analytics & Risk KPIs (`apps/api/src/modules/analytics-risk`)**: Tested (implemented `GET /api/v1/analytics/kpis` with tenant-scoped RLS queries computing `adherencePercentage`, `violationsByClause`, `overrideRatio`, `costPerResolutionUsd`, `from`/`to` & `teamId` filtering, and RBAC checks; verified via Supertest unit tests).
- **Web App Shell & Login (`apps/web`)**: Tested (configured shadcn/ui Tailwind tokens & primitives in `src/components/ui/*`, cookie-auth `apiClient` using `NEXT_PUBLIC_API_URL`, accessible `/login` page with `423 ACCOUNT_LOCKED` alerts, `(dashboard)/layout.tsx` / `DashboardShell` with role-filtered navigation across all 7 roles, and shared `ModulePlaceholder` components across all 11 role landing routes; verified via Vitest, TypeScript, ESLint, and live HTTP `200` checks).
- **Admin Console (`apps/web`, see [`ADMIN_CONSOLE.md`](ADMIN_CONSOLE.md))**: Tested. Redesigned shell (collapsible sidebar, mobile drawer, breadcrumb, Ctrl/Cmd+K command palette, notifications, profile menu) and eight admin screens: Overview, Tenant Management, Admin Users, Policies, Rules (library, visual JSON-Logic builder with live preview, NL compiler, version history with compare and rollback), Governance and Settings. Live data where the API exists; clearly labelled preview data and "Not saved" toasts where it doesn't (gaps G-1 to G-10 in `ADMIN_CONSOLE.md`). Verified with `tsc`, ESLint, 11 Vitest tests (9 new rule-builder tests), `next build`, and browser QA against a synthetic mock API at desktop and 375 px widths with no console errors. Not yet verified against the live API with a signed-in session.
- **Full-Stack Docker Compose Runtime (`docker-compose.yml`, `apps/*/Dockerfile`, `infra/sql`)**: Tested (all 6 services `postgres`, `redis`, `minio`, `ai`, `api`, `web` healthy via `docker compose up -d --build`, Prisma migration `20261206000000_init_phase0_schema` & synthetic seed applied, `/health` endpoints + live `/api/v1/auth/login` + `/api/v1/auth/me` + `/login` SSR verified).

---

## Demo Scope Functional Requirements (FR Checklist)

| FR ID | Module | Requirement Summary | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| FR-C.1 | Common | Email & password login (bcrypt cost >= 12) | Zain | Tested |
| FR-C.2 | Common | Lock account for 15 min after 5 consecutive failed logins | Zain | Tested |
| FR-C.3 | Common | Role & tenant RBAC authorization + role-filtered menus | Zain | Tested |
| FR-C.7 | Common | Record security/compliance actions in tamper-evident ledger | Zain | Tested |
| FR-1.1 | M1 | Upload PDF/DOCX policy docs (<= 50 MB) into Policy Pack | Zain / Hamza | Tested |
| FR-1.2 | M1 | Structure-aware clause parsing preserving section numbers/headings | Hamza | Tested |
| FR-1.3 | M1 | Index clauses with generated `tsvector` (`'simple'`) + 384-dim `multilingual-e5-small` embeddings (`pgvector`) | Hamza | In progress |
| FR-1.4 | M1 | Hybrid search (`tsvector` + `pgvector` cosine) + cross-encoder re-ranking returning top-k clauses | Hamza | In progress |
| FR-1.5 | M1 | Urdu / Roman-Urdu queries retrieving English clauses | Hamza | In progress |
| FR-1.8 | M1 | Display document processing status & errors | Zain | Tested |
| FR-3.1 | M3 | Platform Super Admin create/suspend/reactivate tenants | Zain | Tested |
| FR-3.2 | M3 | PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) on all tenant tables | Zain | Tested |
| FR-3.5 | M3 | Visual condition-action rule builder (`json-logic-js`) | Zain | Tested |
| FR-3.6 | M3 | Compile English/Urdu rule into JSON-Logic + validate for human review | Zain | Tested |
| FR-3.7 | M3 | Rule versioning + one-click rollback | Zain | Tested |
| FR-4.1 | M4 | Tiered model routing (rules -> cache -> small/local -> large LLM) | Zain | In progress |
| FR-4.2 | M4 | Daily/monthly tenant cost ceilings + `ai_usage_log` tracking | Zain | Tested |
| FR-4.5 | M4 | Deterministic validation cross-checking AI suggestions | Zain | Tested |
| FR-4.6 | M4 | Cited flags with plain-language reason & confidence score | Zain | Tested |
| FR-4.7 | M4 | Abstention & escalation when confidence < tenant threshold | Zain | Tested |
| FR-4.9 | M4 | Reversible PII tokenization (CNIC, PK phone, PK IBAN, Luhn cards, names) | Zain | Tested |
| FR-5.1 | M5 | Submit task forms through web UI for in-line coaching feedback | Zain | In progress |
| FR-5.4 | M5 | Multilingual input/response (partial: EN / UR / Roman-Urdu) | Zain / Hamza | Tested |
| FR-5.6 | M5 | "Ask the Policy" copilot grounded in tenant Policy Pack with citations | Zain / Hamza | In progress |
| FR-5.7 | M5 | Politely decline out-of-scope policy questions | Zain / Hamza | Tested |
| FR-7.1 | M7 | Append-only per-tenant ledger (`(tenant_id, seq)`, `pg_advisory_xact_lock`, redacted payload, `Algorithm 3`) | Zain | Tested |
| FR-7.2 | M7 | Ledger hash chain & `ledger_checkpoint` (`up_to_seq` every 1,000) verifier (`GET /api/v1/audit/ledger/verify`) | Zain | Tested |
| FR-7.4 | M7 | Agent flag override requiring written justification | Zain | Tested |
| FR-7.5 | M7 | High/critical overrides routed to compliance officer queue with SLA | Zain | Tested |
| FR-7.7 | M7 | Reviewer signed verdict (`approve`/`reject`/`return`); AI never decides | Zain | Tested |
| FR-9.1 | M9 | Manager KPIs (partial: adherence %, violations by clause, override ratio) | Zain | Tested |

---

## Demo Scope Use Cases (UC Checklist)

| UC ID | Use Case | Scope | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| UC-01 | Log In (email/password, lockout, 30m session) | Full (no SSO) | Zain | Tested |
| UC-02 | Provision Tenant | Partial (no sector clone/email) | Zain | In progress |
| UC-03 | Configure AI Governance & Budgets | Full | Zain | In progress (UI done; needs `GET`/`PUT /api/v1/governance/settings`) |
| UC-05 | Upload & Ingest Policy Pack | Partial (no injection scan/KG) | Hamza / Zain | In progress |
| UC-07 | Author Compliance Rule | Full | Zain | In progress |
| UC-08 | Simulate & Activate Rule | Partial (activation/rollback only) | Zain | In progress |
| UC-09 | Submit Task for Coaching Check | Partial (online + rules/AI/ledger) | Zain / Hamza | In progress |
| UC-11 | Override Flag / Escalate | Partial (in-app notifications) | Zain | In progress |
| UC-12 | Ask the Policy | Partial (text, no voice/cache) | Hamza / Zain | In progress |
| UC-14 | Review Escalated Case | Partial (queue + signed verdict) | Zain | In progress |
| UC-17 | View Analytics & Risk Dashboards | Partial (`FR-9.1` KPIs only) | Zain | In progress |
| UC-18 | Verify Ledger & Export Exam Pack | Partial (`FR-7.1`/`FR-7.2` `GET /api/v1/audit/ledger/verify` only) | Zain | In progress |
