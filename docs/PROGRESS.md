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

---

## Demo Scope Functional Requirements (FR Checklist)

| FR ID | Module | Requirement Summary | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| FR-C.1 | Common | Email & password login (bcrypt cost >= 12) | Zain | Tested |
| FR-C.2 | Common | Lock account for 15 min after 5 consecutive failed logins | Zain | Tested |
| FR-C.3 | Common | Role & tenant RBAC authorization + role-filtered menus | Zain | In progress |
| FR-C.7 | Common | Record security/compliance actions in tamper-evident ledger | Zain | Tested |
| FR-1.1 | M1 | Upload PDF/DOCX policy docs (<= 50 MB) into Policy Pack | Zain / Hamza | Not started |
| FR-1.2 | M1 | Structure-aware clause parsing preserving section numbers/headings | Hamza | Not started |
| FR-1.3 | M1 | Index clauses with generated `tsvector` (`'simple'`) + 384-dim `multilingual-e5-small` embeddings (`pgvector`) | Hamza | Not started |
| FR-1.4 | M1 | Hybrid search (`tsvector` + `pgvector` cosine) + cross-encoder re-ranking returning top-k clauses | Hamza | Not started |
| FR-1.5 | M1 | Urdu / Roman-Urdu queries retrieving English clauses | Hamza | Not started |
| FR-1.8 | M1 | Display document processing status & errors | Zain | Not started |
| FR-3.1 | M3 | Platform Super Admin create/suspend/reactivate tenants | Zain | Tested |
| FR-3.2 | M3 | PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) on all tenant tables | Zain | Tested |
| FR-3.5 | M3 | Visual condition-action rule builder (`json-logic-js`) | Zain | Not started |
| FR-3.6 | M3 | Compile English/Urdu rule into JSON-Logic + validate for human review | Zain | Not started |
| FR-3.7 | M3 | Rule versioning + one-click rollback | Zain | Not started |
| FR-4.1 | M4 | Tiered model routing (rules -> cache -> small/local -> large LLM) | Zain | Not started |
| FR-4.2 | M4 | Daily/monthly tenant cost ceilings + `ai_usage_log` tracking | Zain | Tested |
| FR-4.5 | M4 | Deterministic validation cross-checking AI suggestions | Zain | Not started |
| FR-4.6 | M4 | Cited flags with plain-language reason & confidence score | Zain | Not started |
| FR-4.7 | M4 | Abstention & escalation when confidence < tenant threshold | Zain | Not started |
| FR-4.9 | M4 | Reversible PII tokenization (CNIC, PK phone, PK IBAN, Luhn cards, names) | Zain | Tested |
| FR-5.1 | M5 | Submit task forms through web UI for in-line coaching feedback | Zain | Not started |
| FR-5.4 | M5 | Multilingual input/response (partial: EN / UR / Roman-Urdu) | Zain / Hamza | Not started |
| FR-5.6 | M5 | "Ask the Policy" copilot grounded in tenant Policy Pack with citations | Zain / Hamza | Not started |
| FR-5.7 | M5 | Politely decline out-of-scope policy questions | Zain / Hamza | Not started |
| FR-7.1 | M7 | Append-only per-tenant ledger (`(tenant_id, seq)`, `pg_advisory_xact_lock`, redacted payload, `Algorithm 3`) | Zain | Tested |
| FR-7.2 | M7 | Ledger hash chain & `ledger_checkpoint` (`up_to_seq` every 1,000) verifier (`GET /api/v1/audit/ledger/verify`) | Zain | Tested |
| FR-7.4 | M7 | Agent flag override requiring written justification | Zain | Not started |
| FR-7.5 | M7 | High/critical overrides routed to compliance officer queue with SLA | Zain | Not started |
| FR-7.7 | M7 | Reviewer signed verdict (`approve`/`reject`/`return`); AI never decides | Zain | Not started |
| FR-9.1 | M9 | Manager KPIs (partial: adherence %, violations by clause, override ratio) | Zain | Not started |

---

## Demo Scope Use Cases (UC Checklist)

| UC ID | Use Case | Scope | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| UC-01 | Log In (email/password, lockout, 30m session) | Full (no SSO) | Zain | In progress |
| UC-02 | Provision Tenant | Partial (no sector clone/email) | Zain | In progress |
| UC-03 | Configure AI Governance & Budgets | Full | Zain | Not started |
| UC-05 | Upload & Ingest Policy Pack | Partial (no injection scan/KG) | Hamza / Zain | Not started |
| UC-07 | Author Compliance Rule | Full | Zain | Not started |
| UC-08 | Simulate & Activate Rule | Partial (activation/rollback only) | Zain | Not started |
| UC-09 | Submit Task for Coaching Check | Partial (online + rules/AI/ledger) | Zain / Hamza | Not started |
| UC-11 | Override Flag / Escalate | Partial (in-app notifications) | Zain | Not started |
| UC-12 | Ask the Policy | Partial (text, no voice/cache) | Hamza / Zain | Not started |
| UC-14 | Review Escalated Case | Partial (queue + signed verdict) | Zain | Not started |
| UC-17 | View Analytics & Risk Dashboards | Partial (`FR-9.1` KPIs only) | Zain | Not started |
| UC-18 | Verify Ledger & Export Exam Pack | Partial (`FR-7.1`/`FR-7.2` `GET /api/v1/audit/ledger/verify` only) | Zain | In progress |
