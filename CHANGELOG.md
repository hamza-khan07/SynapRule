# Changelog

All notable changes to SynapRule will be documented in this file.

## [0.1.12-ai-governance] - 2026-12-06
### Added
- Implemented `ai-governance` core privacy, budget, and internal AI service gateway (`FR-4.2`, `FR-4.9`, `ADR-002`):
  - `PIIShield` reversible tokenization (`maskText`, `unmaskText`, `maskObject`, `unmaskObject`) for Pakistani CNICs, Pakistani mobile numbers, Pakistani IBANs, Luhn-verified card numbers, and person names in [`apps/api/src/modules/ai-governance/pii-shield.ts`](apps/api/src/modules/ai-governance/pii-shield.ts).
  - `CostGovernor` and `PrismaCostGovernorRepository` enforcing UTC daily and monthly tenant cost ceilings and logging to `ai_usage_log` inside `withTenantTransaction` in [`apps/api/src/modules/ai-governance/cost-governor.ts`](apps/api/src/modules/ai-governance/cost-governor.ts).
  - Internal `AiServiceClient` for `services/ai` (`/embed`, `/parse`, `/retrieve`) in [`apps/api/src/modules/ai-governance/ai-service.client.ts`](apps/api/src/modules/ai-governance/ai-service.client.ts), intentionally hidden from [`apps/api/src/modules/ai-governance/index.ts`](apps/api/src/modules/ai-governance/index.ts) so callers must go through `AIGovernanceFacade` ([`apps/api/src/modules/ai-governance/facade.ts`](apps/api/src/modules/ai-governance/facade.ts)).
  - Added synthetic-data unit tests in [`apps/api/tests/unit/ai-governance.test.ts`](apps/api/tests/unit/ai-governance.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-4.2` and `FR-4.9` marked `Tested`).

## [0.1.11-tenant-lifecycle] - 2026-12-06
### Added
- Implemented Platform Super Admin tenant provisioning and lifecycle endpoints (`FR-3.1`, `UC-02`) in `tenancy-identity`:
  - `POST /api/v1/tenants` (creates tenant + bcrypt-hashed `TENANT_ADMIN` inside a transaction with `app.current_tenant` set, rejecting duplicate slug/domain/email and reserved `'platform'` slug) in [`apps/api/src/modules/tenancy-identity/repository.ts`](apps/api/src/modules/tenancy-identity/repository.ts) and [`apps/api/src/modules/tenancy-identity/service.ts`](apps/api/src/modules/tenancy-identity/service.ts).
  - `POST /api/v1/tenants/:tenantId/suspend`, `POST /api/v1/tenants/:tenantId/reactivate`, and `PATCH /api/v1/tenants/:tenantId/status` in [`apps/api/src/modules/tenancy-identity/routes.ts`](apps/api/src/modules/tenancy-identity/routes.ts) and [`apps/api/src/modules/tenancy-identity/controller.ts`](apps/api/src/modules/tenancy-identity/controller.ts).
  - Emits `TENANT_CREATED` and `TENANT_STATUS_CHANGED` (`TENANT_SUSPENDED` / `TENANT_REACTIVATED`) events recorded to the audit ledger, while blocking suspended-tenant logins and active sessions.
  - Added Supertest + ledger event lifecycle tests in [`apps/api/tests/unit/tenant-lifecycle.test.ts`](apps/api/tests/unit/tenant-lifecycle.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-3.1` marked `Tested`; `UC-02` marked `In progress`).

## [0.1.10-audit-ledger] - 2026-12-06
### Added
- Implemented `oversight-audit` tamper-evident audit ledger per SRDS `Algorithm 3` (`FR-C.7`, `FR-7.1`, `FR-7.2`, `ADR-006`, `SE-07`):
  - Canonical JSON, PII/secret redaction (`redactLedgerPayload`), SHA-256 hash-chain helpers, and binary Merkle root (`computeMerkleRoot`) in [`apps/api/src/modules/oversight-audit/merkle.ts`](apps/api/src/modules/oversight-audit/merkle.ts).
  - `LedgerService` with `SERIALIZABLE` + `pg_advisory_xact_lock` `append` (creating `ledger_checkpoint` every `1,000` entries per tenant) and chain/checkpoint `verify` in [`apps/api/src/modules/oversight-audit/ledger.service.ts`](apps/api/src/modules/oversight-audit/ledger.service.ts).
  - `registerAuditLedgerSubscriber` recording `DomainEventBus` auth/compliance events to the ledger in [`apps/api/src/modules/oversight-audit/subscriber.ts`](apps/api/src/modules/oversight-audit/subscriber.ts).
  - RBAC-protected `GET /api/v1/audit/ledger/verify` endpoint (`AUDITOR`, `COMPLIANCE_OFFICER`, `TENANT_ADMIN`) wired via [`apps/api/src/modules/oversight-audit/index.ts`](apps/api/src/modules/oversight-audit/index.ts) into [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts).
  - Unit tests ([`apps/api/tests/unit/oversight-audit.test.ts`](apps/api/tests/unit/oversight-audit.test.ts)) and PostgreSQL tamper-detection + `app_user` `UPDATE`/`DELETE` failure integration tests ([`apps/api/tests/integration/ledger-tamper.test.ts`](apps/api/tests/integration/ledger-tamper.test.ts)).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-C.7`, `FR-7.1`, `FR-7.2` marked `Tested`; `UC-18` marked `In progress`).

## [0.1.9-rbac] - 2026-12-06
### Added
- Added `requireTenant` cross-tenant/platform boundary middleware, standalone `requireRole`, and `ROLE_ALLOWED_MENUS` (`getAllowedMenusForRole`) in [`apps/api/src/modules/tenancy-identity/middleware.ts`](apps/api/src/modules/tenancy-identity/middleware.ts) (`FR-C.3`, `SE-02`, `SE-03`).
- Applied `authenticate`, `requireTenant`, and `requireRole` guards across `/api/v1/auth/logout`, `/api/v1/auth/me`, `/api/v1/me` (returning role-filtered `allowedMenus`), `GET /api/v1/tenants`, `GET /api/v1/tenants/:tenantId`, and `GET /api/v1/users` in [`apps/api/src/modules/tenancy-identity/routes.ts`](apps/api/src/modules/tenancy-identity/routes.ts) and [`apps/api/src/app.ts`](apps/api/src/app.ts).
- Added [`apps/api/tests/unit/rbac.test.ts`](apps/api/tests/unit/rbac.test.ts) testing allowed vs forbidden access across all 7 `RoleName` roles, cross-tenant `tenantId` / `X-Tenant-Id` rejection, and role-filtered `allowedMenus`.
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) with RBAC & tenant guard status.

## [0.1.8-auth] - 2026-12-06
### Added
- Implemented `tenancy-identity` authentication, lockout, and sliding sessions (`FR-C.1`, `FR-C.2`, `FR-C.3`, `SE-11`, `UC-01`):
  - Pre-auth `auth_lookup_user` and tenant-scoped `withTenantTransaction` user repository in [`apps/api/src/modules/tenancy-identity/repository.ts`](apps/api/src/modules/tenancy-identity/repository.ts).
  - `RedisSessionStore` (using `SET EX`, `GETEX`, `DEL` for 30-min sliding TTL) and `InMemorySessionStore` in [`apps/api/src/modules/tenancy-identity/session-store.ts`](apps/api/src/modules/tenancy-identity/session-store.ts).
  - `TenancyIdentityService` with bcrypt verification, 5-attempt 15-minute lockout, `tokenVersion` verification, JWT signing, logout, and `AUTH_LOGIN_SUCCEEDED` / `AUTH_LOGIN_FAILED` / `AUTH_ACCOUNT_LOCKED` event emission in [`apps/api/src/modules/tenancy-identity/service.ts`](apps/api/src/modules/tenancy-identity/service.ts).
  - Passport-JWT `httpOnly` cookie strategy (`authenticate`, `requireRole`) in [`apps/api/src/modules/tenancy-identity/middleware.ts`](apps/api/src/modules/tenancy-identity/middleware.ts).
  - HTTP routes (`POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET /api/v1/me`) wired via [`apps/api/src/modules/tenancy-identity/index.ts`](apps/api/src/modules/tenancy-identity/index.ts) into [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts).
  - Unit, Supertest HTTP, and `auth_lookup_user` DB integration tests (`session-store.test.ts`, `tenancy-identity.test.ts`, `auth-lookup.test.ts`).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-C.1`/`FR-C.2` marked `Tested`; `FR-C.3` and `UC-01` marked `In progress`).

## [0.1.7-seed] - 2026-12-06
### Added
- Implemented idempotent database seed script in [`apps/api/prisma/seed.ts`](apps/api/prisma/seed.ts):
  - Upserts all 7 global `RoleName` records, `'platform'` system tenant + Platform Super Admin, Demo Bank (`admin`, `compliance officer`, `agent`, `manager`, `auditor` + `Branch Operations` team), and Demo Law Firm (`admin`, `agent` + `Client Onboarding` team).
  - Reads all passwords exclusively from `SEED_*` environment variables and hashes with `bcryptjs` cost `12` (`SEED_BCRYPT_COST = 12`).
- Added unit tests for seed configuration and env password validation in [`apps/api/tests/unit/seed.test.ts`](apps/api/tests/unit/seed.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) with Phase 0 database seed status.

## [0.1.6-api-foundation] - 2026-12-06
### Added
- Implemented `apps/api` Phase 0 core foundation:
  - Zod-validated environment configuration (`EnvSchema`, `parseEnv`, `getEnv`, `loadLocalEnvFile`) in [`apps/api/src/config/env.ts`](apps/api/src/config/env.ts).
  - Structured `AppError` hierarchy (`BadRequestError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `TooManyRequestsError`, `ServiceUnavailableError`) in [`apps/api/src/shared/errors/app-error.ts`](apps/api/src/shared/errors/app-error.ts).
  - Express middleware (`requestIdMiddleware`, `validateRequest`, `notFoundHandler`, `errorHandler` returning `X-Request-Id` with zero stack traces or raw PII) in [`apps/api/src/shared/middleware/index.ts`](apps/api/src/shared/middleware/index.ts).
  - Typed in-process `DomainEventBus` implementing `DomainEventBusPort` in [`apps/api/src/shared/events/bus.ts`](apps/api/src/shared/events/bus.ts).
  - Prisma client & tenant RLS extension (`createTenantPrismaClient` / `withTenantTransaction` executing `set_config('app.current_tenant', tenantId, true)` inside a transaction) in [`apps/api/src/shared/db/prisma.ts`](apps/api/src/shared/db/prisma.ts).
  - Express app & HTTP server entrypoint with `GET /api/v1/health` and graceful shutdown in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts).
  - Unit tests (`env.test.ts`, `app.test.ts`, `bus.test.ts`) and PostgreSQL `FORCE ROW LEVEL SECURITY` tenant-isolation integration test ([`apps/api/tests/integration/rls-tenant-isolation.test.ts`](apps/api/tests/integration/rls-tenant-isolation.test.ts)).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-3.2` marked `Tested` and `Core API Foundation` status added).

## [0.1.5-db] - 2026-12-06
### Added
- Implemented [`apps/api/prisma/schema.prisma`](apps/api/prisma/schema.prisma) for all 21 Phase 0 demo entities from [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) §4 (`snake_case` `@@map`, direct `tenant_id` on all 19 tenant-owned tables, `clause.embedding vector(384)`, `clause.search_vector tsvector`).
- Implemented [`infra/sql/01_init_roles_and_extensions.sql`](infra/sql/01_init_roles_and_extensions.sql) and [`infra/sql/02_configure_app_user.sh`](infra/sql/02_configure_app_user.sh) for `vector`/`pgcrypto` extensions and `migrator`/`app_user` roles (`NOBYPASSRLS`).
- Created Prisma migration [`apps/api/prisma/migrations/20261206000000_init_phase0_schema/migration.sql`](apps/api/prisma/migrations/20261206000000_init_phase0_schema/migration.sql) with `GENERATED ALWAYS AS (to_tsvector('simple', ...)) STORED` + GIN index (`ADR-005`), HNSW cosine index (`ADR-004`), `FORCE ROW LEVEL SECURITY` policies on all 19 tenant-owned tables, least-privilege `app_user` grants, `prevent_ledger_mutation()` trigger on `ledger_entry` (`ADR-006`, `SE-07`), and `SECURITY DEFINER` `auth_lookup_user(text)` (`ADR-003`, `SE-03`).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) with Phase 0 database status.

## [0.1.4-shared] - 2026-12-06
### Added
- Implemented `@synaprule/shared` (`packages/shared`) core contracts and utilities:
  - SRDS enums and Zod enum schemas (`RoleName`, `TenantStatus`, `SectorType`, `DocumentStatus`, `DocumentType`, `DocumentFormat`, `PolicyChangeType`, `RuleStatus`, `Severity`/`FlagSeverity`, `SubmissionStatus`, `CheckStatus`, `FlagStatus`, `CaseStatus`, `VerdictDecision`, `FeedbackLabel`, `Language`, `ModelTier`, `LlmProviderType`, `LedgerEventType`) in `packages/shared/src/enums/index.ts`.
  - Thin `json-logic-js` wrapper (`validateJsonLogic`, `evaluateJsonLogic`, `evaluateRuleCondition`, `evaluateRulesBatch`, `getReferencedFields`, and deterministic `matches` regex operator) in `packages/shared/src/rule-logic/index.ts`.
  - Shared Zod DTO schemas (`common`, `auth`, `tenant`, `ai-governance`, `policy`, `rule`, `coaching`, `oversight-audit`, `analytics`) in `packages/shared/src/schemas/`.
  - Typed in-process `DomainEvent` contracts, `DomainEventBusPort`, `createDomainEvent`, and `mapDomainEventToLedgerEventType` in `packages/shared/src/events/index.ts`.
  - Vitest unit tests covering enums, `json-logic-js` validation/evaluation, Zod DTOs, and domain events (`packages/shared/tests/*.test.ts`).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) with `packages/shared` status.

## [0.1.3-docs] - 2026-12-05
### Changed
- Synced all workspace markdown documentation ([`AGENTS.md`](AGENTS.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/DEMO_SCOPE.md`](docs/DEMO_SCOPE.md), [`docs/SETUP.md`](docs/SETUP.md), and [`docs/PROGRESS.md`](docs/PROGRESS.md)) with the updated authoritative SRDS ([`docs/srds/SynapRule-FinalSRDs.pdf`](docs/srds/SynapRule-FinalSRDs.pdf) / [`docs/srds/SynapeRule-FinalSRDS.docx`](docs/srds/SynapeRule-FinalSRDS.docx)) while keeping all Hamza/Zain ownership assignments unchanged:
  - Replaced stale references to `SynapRule-SRDsFinal.pdf` / `FINALSRDS.docx` with the new SRDS filenames.
  - Added `ADR-006` and updated architecture/ledger notes to match `Algorithm 3` (`pg_advisory_xact_lock`, hash including `tenant.id` and `seq`, `ledger_checkpoint(tenant_id, up_to_seq, merkle_root)`, and PII-redacted `payload`).
  - Updated `ADR-001` through `ADR-005` and Mermaid diagrams for stateless `services/ai`, `AI Governance Layer`-hosted `LLMProvider` adapters (cloud API + optional Ollama `:11434`), direct `tenant_id` `FORCE RLS` (`Section 5.3.1`), `token_version` session revocation, and `MCP TypeScript SDK`.

## [0.1.2-docs] - 2026-12-05
### Changed
- Synced module, FR, and UC ownership in [`docs/PROGRESS.md`](docs/PROGRESS.md) to match [`AGENTS.md`](AGENTS.md) (`Hamza`: `services/ai`, parsing, embeddings, hybrid retrieval, synthetic policy docs; `Zain`: `apps/api`, `apps/web`, auth/RBAC, core modules, audit ledger).

## [0.1.1-srds] - 2026-12-03
### Changed
- Aligned [`docs/srds/FINALSRDS.docx`](docs/srds/FINALSRDS.docx) with Phase 0 architecture decisions (`ADR-001` through `ADR-005`):
  - Updated remaining `Node.js 20` references (`Table 2.2`, `Figure 5.2`) to `Node.js 22 LTS`.
  - Aligned clause retrieval and schema (`Table 3.1` `FR-1.3`/`FR-1.4`, `Table 3.15`, `Table 5.1`, `Table 5.3`, `Table 5.4`, `Figure 2.2`, `Figure 5.1`, `Figure 5.3`, `Figure 5.8`) to `384`-dim `intfloat/multilingual-e5-small` embeddings and generated PostgreSQL `tsvector` (`'simple'`) keyword search.
  - Updated multi-tenancy and RLS documentation (`Section 5.3`, `Table 5.1`, `Table 5.3`, `Table 5.4`, `Figure 5.1`, `Figure 5.3`, `Figure 5.8`–`5.10`) to reflect direct `tenant_id` on all tenant-owned child tables, `FORCE ROW LEVEL SECURITY` via non-owner `app_user` (`migrator` for migrations), constrained `SECURITY DEFINER` `auth_lookup_user` for pre-auth login, global `role` lookup, reserved `'platform'` system tenant, `tenant.slug`/`domain`/`confidence_threshold`, and `users.failed_login_attempts`/`locked_until`/`token_version`.
  - Moved `LLMProvider` adapters under Core `AI Governance Layer` across `Section 3.3.3`, `Table 5.1`, `Table 5.2`, `Figure 2.2`, `Figure 5.1`, and `Figure 5.2`; aligned `Table 3.15` MCP SDK entry to `MCP TypeScript SDK`.
  - Updated ledger design (`Algorithm 3`, `Algorithm 1`, `Algorithm 8`, `Table 5.3`, `Table 5.4`, `Figure 5.5`, `Figure 5.9`) with composite `PK (tenant_id, seq)`, nullable `actor_user_id`, redacted `payload`, and `ledger_checkpoint` Merkle-root checkpoints every `1,000` entries.
  - Standardized `/api/v1` routes across `Table 5.3`, `Table 5.5` (`POST /api/v1/checks`), and sequence diagrams (`Figure 5.11`–`5.33`, including `GET /api/v1/audit/ledger/verify` and `POST /api/v1/audit/exam-packs`).
  - Cleaned up `FINALSRDS.docx` formatting: restored `TableCaption` styling and stripped 6 manual line breaks on `Table 2.2`, removed 90 redundant empty spacer/break paragraphs, converted manual page breaks to `pageBreakBefore`, enforced `<w:cantSplit/>` on all 353 missing table rows (all 23 Use Case forms and 8 Algorithm boxes), added shaded styling to Algorithm boxes, scaled resized figures proportionally, converted List of Figures (42) and List of Tables (34) page references to bookmark-backed `PAGEREF` fields, and enabled `updateFields` on open.

## [0.1.0-setup] - 2026-11-30
### Added
- Initialized Git repository on `main` and scaffolded pnpm + Turborepo monorepo (`packages/shared`, `apps/api`, `apps/web`, `services/ai`, `infra/sql`).
- Configured root `package.json` (`engines.node >= 22`), TypeScript base config, ESLint, Prettier, Ruff, Vitest unit/integration configs, Dockerfiles, and `docker-compose.yml`.
- Created initial documentation (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`, `docs/DEMO_SCOPE.md`, `docs/SETUP.md`).
