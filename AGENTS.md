# AGENTS.md — SynapRule Developer & Agent Handbook

> **Mandatory Workflow Rule**:
> **Before any task**: read `AGENTS.md` and `docs/PROGRESS.md`.
> **After any task**: update `docs/PROGRESS.md` and `CHANGELOG.md`.

---

## 1. Project Summary

**SynapRule** is an AI-powered, multi-sector, multi-tenant compliance and policy-adherence coaching platform (COMSATS University Islamabad FYP by Hamza Aftab Khan and Muhammad Zain Masood).
The complete specification and source of truth for names, requirement IDs (`FR-x.y`), use cases (`UC-xx`), entities, algorithms, and NFRs is [`docs/srds/SynapRule-FinalSRDs.pdf`](docs/srds/SynapRule-FinalSRDs.pdf) (Word source: [`docs/srds/SynapeRule-FinalSRDS.docx`](docs/srds/SynapeRule-FinalSRDS.docx)).

### Ownership Split
- **Hamza**: `services/ai`, policy parsing, embeddings (`intfloat/multilingual-e5-small`), hybrid retrieval, synthetic policy documents.
- **Zain**: `apps/api`, `apps/web`, authentication/RBAC, audit ledger (`oversight-audit`).

---

## 2. Technology Stack

- **Monorepo**: `pnpm` workspaces (`>=9`) + Turborepo (`engines.node >= 22`, Docker targets Node.js 22 LTS; see `ADR-001`).
- **Frontend (`apps/web`)**: Next.js 14 (App Router), TypeScript (strict), Tailwind CSS, shadcn/ui.
- **Core API (`apps/api`)**: Node.js 22 LTS, Express, TypeScript (strict), Prisma ORM, Zod, BullMQ, Passport-JWT. Modular monolith architecture (`ADR-002`).
- **Shared (`packages/shared`)**: Zod DTO schemas, enums, domain events, and a thin `json-logic-js` wrapper shared identically by `apps/api` and `apps/web` (SRDS Section 2.6).
- **AI Service (`services/ai`)**: Python 3.11, FastAPI, Pydantic, `sentence-transformers` (`intfloat/multilingual-e5-small`, 384-dim, CPU only, `"query:"` / `"passage:"` prefixes), PyMuPDF, `python-docx` (stateless microservice; makes no LLM calls).
- **Data & Infrastructure (`infra/`, `docker-compose.yml`)**: PostgreSQL 16 + `pgvector` (with `FORCE ROW LEVEL SECURITY` and generated `tsvector` `'simple'`, `ADR-003`/`ADR-005`), Redis 7, MinIO (S3 API), optional local Ollama (`:11434`).
- **Testing & Linting**: Vitest + Supertest (`test:unit` vs `test:integration`), Pytest, ESLint + Prettier (TS), Ruff (Python).

---

## 3. Folder Map

```text
.
├── apps/
│   ├── api/                 # Express modular monolith + Prisma + Vitest
│   │   ├── prisma/          # schema.prisma, SQL migrations, seed.ts
│   │   ├── src/
│   │   │   ├── config/      # Env validation
│   │   │   ├── shared/      # Prisma RLS extension, event bus, errors, middleware
│   │   │   └── modules/     # Module boundary: expose ONLY index.ts
│   │   │       ├── tenancy-identity/
│   │   │       ├── policy-management/
│   │   │       ├── rule-engine/
│   │   │       ├── coaching/
│   │   │       ├── oversight-audit/
│   │   │       ├── analytics-risk/
│   │   │       ├── ai-governance/
│   │   │       ├── learning/                 # Placeholder (out of demo scope)
│   │   │       └── integration-notification/ # In-app notifications (rest of M10 out of demo scope)
│   │   └── tests/           # unit/ and integration/
│   └── web/                 # Next.js App Router PWA & Admin/Reviewer Console
├── packages/
│   └── shared/              # Shared enums, Zod DTOs, events, json-logic-js wrapper
├── services/
│   └── ai/                  # Stateless Python 3.11 FastAPI AI microservice
├── infra/
│   └── sql/                 # PostgreSQL roles, pgvector, RLS & trigger init SQL
├── docs/
│   ├── srds/                # Authoritative SRDS PDF & DOCX (`SynapRule-FinalSRDs.pdf`, `SynapeRule-FinalSRDS.docx`)
│   ├── ARCHITECTURE.md      # Module map, request flows, AI pipeline, ERD
│   ├── DECISIONS.md         # Architecture Decision Records (ADR-001..006)
│   ├── DEMO_SCOPE.md        # 30% demo scope vs deferred items
│   ├── PROGRESS.md          # FR / UC status checklist
│   └── SETUP.md             # Fresh-clone runbook
├── docker-compose.yml       # postgres, redis, minio, ai, api, web
├── AGENTS.md / CLAUDE.md / GEMINI.md
└── CHANGELOG.md
```

---

## 4. Commands

```bash
pnpm dev                # Start dev servers via Turborepo
pnpm lint               # ESLint across TS packages/apps
pnpm typecheck          # TypeScript strict check
pnpm format             # Prettier check
pnpm test:unit          # Fast unit tests (no Docker/DB required)
pnpm test:integration   # Real PostgreSQL RLS & ledger tamper integration tests
pnpm test               # Default unit test run
pnpm db:migrate         # Run Prisma + SQL migrations (uses DATABASE_MIGRATE_URL)
pnpm db:seed            # Seed platform & synthetic demo tenants (uses env passwords)
docker compose up -d    # Start postgres, redis, minio, ai, api, web
```

---

## 5. Coding & Architecture Conventions

1. **Modular Monolith Boundaries (`apps/api/src/modules/*`)**:
   - Structure each active module as `routes -> controller -> service -> repository`.
   - Expose **only** the module's public interface via `index.ts`.
   - Modules must **never** import another module's internal files or query another module's tables directly.
   - Cross-module side effects must flow through the typed in-process `DomainEventBus`.
2. **Database & RLS (`ADR-003`, `ADR-006`)**:
   - Table names are `snake_case` matching SRDS Table 5.4 (`@@map`).
   - Every tenant-owned table (including child/join tables) carries `tenant_id` directly and enforces `FORCE ROW LEVEL SECURITY` using `current_setting('app.current_tenant', true)` (`SRDS 5.3.1`, `FR-3.2`).
   - Two DB roles: `migrator` (table owner, runs migrations/seeds) and `app_user` (runtime API role — non-owner, non-superuser). Pre-auth email login runs exclusively via the constrained `SECURITY DEFINER` function `auth_lookup_user` (`SE-03`).
   - `role` is a global shared lookup table without `tenant_id`; Platform Super Admins belong to the reserved `'platform'` system tenant.
   - Runtime queries execute inside a transaction calling `set_config('app.current_tenant', $tenantId, true)` first.
   - `ledger_entry` is **append-only** (`PK (tenant_id, seq)`, nullable `actor_user_id`, PII-redacted `jsonb` `payload`): `app_user` only has `SELECT, INSERT`, reinforced by a `BEFORE UPDATE OR DELETE` trigger (`SE-07`); writes serialize per tenant via `pg_advisory_xact_lock(hash(tenant.id))` and write a `ledger_checkpoint(tenant_id, up_to_seq, merkle_root)` row every `1,000` entries (`Algorithm 3`).
3. **AI Governance Facade**:
   - Core modules never call `services/ai` or any LLM adapter directly — every call passes through `AIGovernance` (`PIIShield.mask -> CostGovernor.check -> ModelRouter -> LLMProvider -> DeterministicValidator -> ConfidenceScorer -> PIIShield.unmask -> usage logging`).
   - `LLMProvider` adapters (commercial LLM API and local Ollama `:11434`) live inside `ai-governance` (`apps/api`), whereas `services/ai` (`FastAPI`) is stateless and never calls a language model.
   - `intfloat/multilingual-e5-small` requires `"query: "` prefix for queries and `"passage: "` prefix for policy clauses.
4. **TypeScript & Python Standards**:
   - TypeScript `strict: true`, Zod validation on all API inputs, ESLint + Prettier clean.
   - Python 3.11 formatted/linted with `ruff`, typed with Pydantic v2.

---

## 6. Golden Rules

- **AI never makes a final compliance decision** (SRDS `SF-01`).
- **Every AI call goes through `AIGovernance`; every security/compliance event goes to the ledger** (`FR-C.7`, `FR-7.1`).
- **Never put secrets or real PII in code, seeds, logs, or tests** (`SF-08`, `SE-05`). Use synthetic data only.
- **Do not implement anything outside the current phase/scope**; leave `// TODO(FR-x.y)` markers for deferred work.
- **Work in small steps**; run lint + tests after each step and do not continue while anything is failing.
- **If an SRDS detail is ambiguous or conflicts with requirements, stop and ask instead of guessing.**
