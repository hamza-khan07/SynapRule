# Changelog

All notable changes to SynapRule will be documented in this file.

## [0.1.30-restore-m7-m9-m10-backend] - 2026-12-23
### Added
- Restored the M7 (`oversight-audit`), M9 (`analytics-risk`) and M10 in-app notification backends removed in 0.1.25:
  - [`oversight-audit`](apps/api/src/modules/oversight-audit/index.ts) and [`analytics-risk`](apps/api/src/modules/analytics-risk/index.ts), with their unit and integration tests, recovered from git history.
  - Rebuilt from the shared DTOs, because the 0.1.24 code was never committed: `GET /api/v1/audit/ledger/entries`, `EscalationCaseDto.detail`, ledger-derived `lastLoginAt`, and the [`integration-notification`](apps/api/src/modules/integration-notification/index.ts) module (`GET /api/v1/notifications`, `POST /api/v1/notifications/:notificationId/read`, `POST /api/v1/notifications/read-all`).
  - Cross-module access goes through ports only: `CoachingOversightPort`, `UserDirectoryPort`, `SubmissionOwnerPort` and `setLastLoginProvider`. `tenancy-identity` no longer needs to read `ledger_entry`.
  - Re-added the coaching abstention hook, so abstained checks open an escalation case again.
  - Notifications go to compliance officers (or tenant admins if there are none) on escalation, to the submitting agent on a verdict, and to tenant admins and compliance officers when a policy document is indexed or fails.
- New tests: [`integration-notification.test.ts`](apps/api/tests/unit/integration-notification.test.ts) and the PostgreSQL suite [`oversight-notifications.test.ts`](apps/api/tests/integration/oversight-notifications.test.ts).
### Changed
- Reconnected `/reviewer`, `/audit`, `/analytics`, `/overview`, the flag override dialog and the notification bell (refreshes every minute and on open) to the live API, and replaced the "backend removed" texts in English, Urdu and Roman Urdu.
### Fixed
- Two defects in the original oversight code (0.1.17):
  - The submission status is now computed from all flags of the submission ([`submission-status.ts`](apps/api/src/modules/coaching/submission-status.ts)), under a row lock. Overriding or approving one flag no longer lifts the hold of another escalated flag, undoes a rejection, or clears a submission that still has open flags.
  - A flag returned by the reviewer can be overridden again: it gets a new escalation case and the earlier signed verdict is kept. Migration `20261223000000_allow_new_case_for_returned_flag` replaces the unique index on `escalation_case.flag_id` with one unresolved case per flag. The case is created before the flag changes, so a failure no longer leaves the flag stuck.
### Verified
- Typecheck, ESLint, 75 API and 20 web unit tests, `next build`, and 13 integration tests on throwaway PostgreSQL databases with the new migration applied. Signed-in browser run of override, escalation, notification, verdict, ledger verification and KPIs on a throwaway seeded database.
### Known issues
- Cases do not escalate automatically when the SLA expires (`FR-7.5`, `Algorithm 8`).

## [0.1.29-ui-visual-redesign] - 2026-12-11
### Changed
- **Complete visual redesign of the web console (`apps/web`)**. Visual and UX only: no API, authentication or business-logic changes.
  - **Theme system**: new [`ThemeProvider`](apps/web/src/lib/theme.tsx) with Light, Dark and System modes, stored per browser (`synaprule.theme`), applied before first paint (no flash), following OS changes in System mode and syncing across tabs. Switch it from the header ([`ThemeSwitcher`](apps/web/src/components/shell/theme-switcher.tsx)), the sign-in page, or **Settings → Interface → Appearance**. Labels translated for EN / UR / Roman Urdu.
  - **Design tokens**: rebuilt light and dark palettes in [`globals.css`](apps/web/src/app/globals.css) (indigo `#4F46E5` + violet `#8B5CF6`; deep navy dark mode with layered surfaces). Added `primary-solid`, `brand`, `subtle`, `track`, `tooltip`, sidebar and JSON-Logic code-colour tokens. Shadows now come from CSS variables. Light-only hardcoded colours across components were replaced with tokens.
  - **Typography**: Instrument Sans for the UI and JetBrains Mono for code (were IBM Plex Sans and IBM Plex Mono). Noto Naskh Arabic is unchanged.
  - **Brand**: new "synapse S" logo mark, wordmark and lockup ([`logo.tsx`](apps/web/src/components/shell/logo.tsx)), an SVG favicon (`public/icon.svg`), and a decorative animated synapse field for the dashboard hero and the sign-in page.
  - **Shell**: Linear-style frame. The sidebar sits on the window background and the content is an inset rounded sheet with its own scroll. Navigation items use per-module hue tiles; there are a theme toggle in the header, a role chip in the account menu, gradient avatars, and a refreshed mobile drawer and loading skeleton.
  - **Components**: restyled buttons (gradient primary), inputs, selects, tables, badges (pill), tabs, segmented controls, switches, progress bars, dialogs, sheets, dropdowns, popovers, tooltips, toasts (theme-aware) and alerts. `PageHeader` now shows the module's icon tile automatically, based on the route.
  - **Dashboard (`/overview`)**: hero with greeting and primary actions. The platform view adds a tenant-growth area chart (crosshair and keyboard-readable), a tenant-status segment bar and tenants by sector. The tenant view shows live rule and policy-pack counts, rule coverage and active rules by severity. The tenant view's former placeholder KPI strip (adherence, checks run, flagged, override ratio), which always showed "—", was replaced by these live counts; the analytics-disabled notice remains.
  - **Sign-in (`/login`)**: split layout with a brand panel, plus theme and language toggles.
  - New chart primitives `AreaChart` and `SegmentBar` in [`charts.tsx`](apps/web/src/components/admin/charts.tsx).
- Verified with `tsc`, ESLint, 20 Vitest tests and `next build`. Browser-checked in light and dark at 1024 px, 1440 px and 375 px against a synthetic mock API. Not yet checked against the live API with a signed-in session.

## [0.1.28-registration-validation-and-i18n] - 2026-12-10
### Added & Fixed
- **Strict Email & Password Registration Validation (`packages/shared`, `apps/api`, `apps/web`)**:
  - Added `ValidEmailSchema` (proper format, domain TLD, no leading/trailing/consecutive dots) and `StrongPasswordSchema` (minimum 8 characters, at least one lowercase letter `[a-z]`, one number `[0-9]`, and one special character) in [`packages/shared/src/schemas/common.ts`](packages/shared/src/schemas/common.ts), wired into `CreateUserRequestSchema`, `CreateTenantRequestSchema`, `UpdateMyPreferencesRequestSchema`, and `LoginRequestSchema`.
  - Updated [`generateTemporaryPassword`](apps/web/src/lib/form.ts) to always satisfy `StrongPasswordSchema`, surfaced validation messages & hints directly in [`UserFormDialog`](apps/web/src/components/admin/users/user-form-dialog.tsx), [`CreateTenantDialog`](apps/web/src/components/admin/tenants/create-tenant-dialog.tsx), [`/settings`](apps/web/src/app/(dashboard)/settings/page.tsx), and [`/login`](apps/web/src/app/login/page.tsx), and added schema + Supertest coverage.
  - Sanitized [`.env.example`](.env.example) by replacing exposed Neon database host/credentials with local placeholder values and clearing the placeholder `LLM_CLOUD_API_KEY` value.
- **Full App Urdu & Roman Urdu Language Switching (`apps/web`, `apps/api`)**:
  - Fixed [`LanguageProvider`](apps/web/src/lib/i18n.tsx) and [`LanguageSwitcher`](apps/web/src/components/shell/language-switcher.tsx) to sync `document.documentElement.lang`/`dir`, `session.user.language`, and `localStorage`, and converted [`DashboardShell`](apps/web/src/components/shell/dashboard-shell.tsx) + [`globals.css`](apps/web/src/app/globals.css) positioning to RTL-safe logical CSS properties (`start-0`, `ps-`, `pe-`, `border-e`, `rtl:rotate-180`).
  - Expanded English, Urdu (`ur`), and Roman Urdu (`roman_urdu`) translations across navigation, command palette, notifications popover, `/login`, `/settings`, `/overview`, admin screens (`/admin/users`, `/admin/policies`, `/admin/rules`, `/admin/governance`, `/super-admin/tenants`), `/analytics`, `/audit`, `/reviewer`, and backend coaching fallback/abstention messages in [`coaching/service.ts`](apps/api/src/modules/coaching/service.ts).

## [0.1.27-editable-settings-profile] - 2026-12-09
### Added
- **Editable Profile Settings (`packages/shared`, `apps/api`, `apps/web`)**:
  - Extended `UpdateMyPreferencesRequestSchema` in [`packages/shared/src/schemas/auth.ts`](packages/shared/src/schemas/auth.ts) and `PATCH /api/v1/me` in [`tenancy-identity`](apps/api/src/modules/tenancy-identity/repository.ts) to update `fullName`, `email` (normalized lowercase with `409 EMAIL_EXISTS` duplicate guard), and `language` for any signed-in user while keeping `role` and workspace (`tenantSlug`) locked for RBAC and tenant isolation.
  - Added `updateUser` to [`SessionContext`](apps/web/src/components/shell/session-context.tsx) / [`DashboardShell`](apps/web/src/components/shell/dashboard-shell.tsx), `usersApi.updateMe` to [`endpoints.ts`](apps/web/src/lib/api/endpoints.ts), and converted the Profile panel in [`/settings`](apps/web/src/app/(dashboard)/settings/page.tsx) into a validated editable form with live header/sidebar sync.
  - Added Supertest unit assertions for `PATCH /api/v1/me` profile updates and duplicate-email conflict checks in [`apps/api/tests/unit/full-api-endpoints.test.ts`](apps/api/tests/unit/full-api-endpoints.test.ts).

## [0.1.26-policy-document-delete] - 2026-12-08
### Added
- **Policy Document Deletion (`apps/api`, `apps/web`)**:
  - Added `DELETE /api/v1/policies/documents/:documentId` in [`apps/api/src/modules/policy-management/`](apps/api/src/modules/policy-management/routes.ts) (`RoleName.TENANT_ADMIN` + `FORCE ROW LEVEL SECURITY` tenant isolation), checking for active coaching `Citation` references (`409` `DOCUMENT_IN_USE`), cascading `document_version` / `clause` / `rule_clause` rows, and removing stored files from MinIO via `storage.deleteObject`.
  - Added `policiesApi.deleteDocument` in [`apps/web/src/lib/api/endpoints.ts`](apps/web/src/lib/api/endpoints.ts), a destructive `Delete` item in the three-dots (`...`) action menu on [`/admin/policies`](apps/web/src/app/(dashboard)/admin/policies/page.tsx), and a `Delete document` button in [`DocumentDrawer`](apps/web/src/components/admin/policies/document-drawer.tsx), backed by [`ConfirmDialog`](apps/web/src/components/admin/confirm-dialog.tsx).
  - Added unit tests covering `204`, MinIO deletion, `404`, `409 DOCUMENT_IN_USE`, and `403` RBAC in [`apps/api/tests/unit/policy-management.test.ts`](apps/api/tests/unit/policy-management.test.ts).

## [0.1.25-remove-m7-m9-m10-backend] - 2026-12-08
### Removed
- Removed M7 (`oversight-audit`), M9 (`analytics-risk`), and M10 (`integration-notification` / notifications) backend modules, routes, services, ledger subscriber, cross-module coaching oversight hooks, and associated backend tests while preserving all frontend dashboards and database tables:
  - Cleared [`apps/api/src/modules/oversight-audit/`](apps/api/src/modules/oversight-audit/index.ts) and [`apps/api/src/modules/analytics-risk/`](apps/api/src/modules/analytics-risk/index.ts) back to module placeholders (`integration-notification` remains placeholder).
  - Unmounted `/api/v1/oversight/*`, `/api/v1/audit/*`, `/api/v1/analytics/*`, and `/api/v1/notifications/*` from [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts).
  - Decoupled [`coaching`](apps/api/src/modules/coaching/service.ts) abstention escalation hooks and [`tenancy-identity`](apps/api/src/modules/tenancy-identity/repository.ts) `ledger_entry` login query so M1/M3/M4/M5 functionalities continue working cleanly without M7/M9/M10.
  - Updated [`/analytics`](apps/web/src/app/(dashboard)/analytics/page.tsx), [`/audit`](apps/web/src/app/(dashboard)/audit/page.tsx), [`/reviewer`](apps/web/src/app/(dashboard)/reviewer/page.tsx), [`/overview`](apps/web/src/app/(dashboard)/overview/page.tsx), [`FlagCard`](apps/web/src/components/coaching/flag-card.tsx), and [`NotificationsButton`](apps/web/src/components/shell/dashboard-shell.tsx) to keep all dashboards intact without calling removed endpoints.

## [0.1.24-full-api-frontend-wiring] - 2026-12-08
### Added
- Completed backend API endpoints and live frontend wiring across `packages/shared`, `apps/api`, and `apps/web` (`FR-C.3`, `FR-3.1`, `FR-4.2`, `FR-5.1`, `FR-7.1`, `FR-7.5`, `FR-9.1`; `UC-03`, `UC-11`, `UC-14`, `UC-17`, `UC-18`):
  - **Tenancy, Users, Teams & Preferences** ([`tenancy-identity`](apps/api/src/modules/tenancy-identity/routes.ts)): added `GET /api/v1/admin/users` (Platform Super Admin cross-tenant directory), `POST /api/v1/users`, `PATCH /api/v1/users/:userId` (role/name/active updates with token invalidation and ledger events), `GET /api/v1/teams`, `PATCH /api/v1/me` (persisted language preference), `'users-roles'` menu entitlement for Super Admin, and ledger-derived `lastLoginAt` on `UserDto`.
  - **AI Governance Settings & Usage** ([`ai-governance`](apps/api/src/modules/ai-governance/routes.ts)): added `GET /api/v1/governance/settings`, `PUT /api/v1/governance/settings` (with `GOVERNANCE_SETTINGS_UPDATED` ledger event), and `GET /api/v1/governance/usage` returning daily spend series from `ai_usage_log` (supports `?tenantId=` for Super Admin).
  - **Coaching, Oversight, Ledger & Notifications**: added `GET /api/v1/checks` (`?mine=true`), enriched `EscalationCaseDto.detail` (flag reason, submitted fields, override justification, and policy citations) via `CoachingOversightPort`, `GET /api/v1/audit/ledger/entries`, and `GET /api/v1/notifications` + `POST /api/v1/notifications/:notificationId/read` + `POST /api/v1/notifications/read-all`.
  - **Live Frontend Integration**: removed preview stubs from [`admin/users`](apps/web/src/app/(dashboard)/admin/users/page.tsx) and [`admin/governance`](apps/web/src/app/(dashboard)/admin/governance/page.tsx), wired live case context in [`reviewer`](apps/web/src/app/(dashboard)/reviewer/page.tsx), live entries & JSON exam pack export in [`audit`](apps/web/src/app/(dashboard)/audit/page.tsx), live check history in [`agent`](apps/web/src/app/(dashboard)/agent/page.tsx), team filtering in [`analytics`](apps/web/src/app/(dashboard)/analytics/page.tsx), and live notifications + language persistence in [`dashboard-shell.tsx`](apps/web/src/components/shell/dashboard-shell.tsx) / [`language-switcher.tsx`](apps/web/src/components/shell/language-switcher.tsx).
  - Added Supertest integration unit suite in [`apps/api/tests/unit/full-api-endpoints.test.ts`](apps/api/tests/unit/full-api-endpoints.test.ts).

## [0.1.23-role-screens] - 2026-12-07
### Added
- Role screens in `apps/web` (`FR-5.1`, `FR-5.4`, `FR-5.6`, `FR-7.4`, `FR-7.7`, `FR-7.2`, `FR-9.1`; `UC-09`, `UC-11`, `UC-12`, `UC-14`, `UC-17`, `UC-18`). See [`docs/ADMIN_CONSOLE.md`](docs/ADMIN_CONSOLE.md).
  - Agent home (`/agent`): start a check or ask a question, active rules to watch, and checks run in this browser.
  - Submit Task Check (`/coaching/submit`): task form inferred from the active rules' JSON-Logic, flags shown under the field they apply to with severity, reason, confidence and expandable clause citations, and override with written justification.
  - Ask the Policy (`/coaching/ask`): chat with cited answers, confidence and tier, follow-up suggestions, out-of-scope and abstained states.
  - Language switcher (English / اردو / Roman Urdu) in the top bar. Agent screens are translated, Urdu renders right-to-left in Noto Naskh Arabic, and the choice is sent as `language` on checks and questions.
  - Reviewer Queue (`/reviewer`): SLA countdowns, filters, case drawer, approve / reject / return with confirmation, and the signed verdict digest.
  - Audit Ledger (`/audit`): on-demand verification of the whole ledger or an entry range, with tamper results and session history.
  - Analytics & Risk (`/analytics`): adherence, checks, flagged share, override ratio, violations by clause, check outcomes and AI cost per check for 7 / 30 / 90 days or all time.
  - Endpoint wrappers for checks, ask, overrides, cases, verdicts, ledger verification and KPIs.
  - 7 Vitest tests in [`apps/web/tests/coaching.test.ts`](apps/web/tests/coaching.test.ts) for field inference, task templates, value coercion and translation.
### Changed
- `Field` accepts a string for `optional` so translated forms can label optional fields.
### Known gaps
- G-11 to G-17 in `docs/ADMIN_CONSOLE.md` (case details, own check history, ledger entries, saving the user language, teams, task templates, translated navigation).
- Screens were browser-tested against a mock API. They were not run end-to-end against the seeded Docker stack.

## [0.1.22-admin-console] - 2026-12-07
### Added
- Enterprise admin console in `apps/web` (`FR-1.1`, `FR-1.8`, `FR-3.1`, `FR-3.5`–`FR-3.7`, `UC-02`, `UC-03`, `UC-05`, `UC-07`). See [`docs/ADMIN_CONSOLE.md`](docs/ADMIN_CONSOLE.md).
  - Design system: light theme tokens, IBM Plex Sans/Mono, status palette, elevation levels, and new primitives (dialog, sheet, dropdown menu, popover, tooltip, toaster, table, field, switch, progress, tabs, segmented control, skeleton).
  - Shell: collapsible sidebar with saved state, mobile drawer, breadcrumb, Ctrl/Cmd+K command palette, notifications popover, profile menu, and Overview/Settings entries. Admin Users now appears for platform super admins.
  - New `/overview` (role-adaptive KPIs, tenants, service health, quick actions) and `/settings` (profile, session security, interface preferences, API endpoint).
  - Tenant Management, Admin Users, Policies (drag-and-drop upload with real progress, live pipeline status, retry), Rules (visual JSON-Logic builder with nested groups and live preview, NL compiler review, version history with compare/rollback) and Governance (budget meters, 14-day spend chart, limits, confidence threshold slider, confirmation).
  - Typed endpoint wrappers in `src/lib/api/endpoints.ts`, XHR upload with progress, `useResource` hook, shared-schema form validation, and clearly separated preview data in `src/lib/preview`.
  - 9 Vitest tests for the rule builder and line diff in [`apps/web/tests/rule-builder.test.ts`](apps/web/tests/rule-builder.test.ts).
  - Opt-in dev proxy in `next.config.mjs` (`API_PROXY_TARGET`) for same-origin cookies in local development.
### Changed
- Replaced the placeholder admin pages (`admin/policies`, `admin/rules`, `admin/users`, `admin/governance`, `super-admin/tenants`). Admin roles now land on `/overview`.
- Resized the login password toggle to match the new input height.
### Known gaps
- Endpoints the console needs but the API lacks are listed as G-1 to G-10 in `docs/ADMIN_CONSOLE.md`. Those screens use labelled preview data and never report a save that did not happen.

## [0.1.21-web-dashboard-placeholders] - 2026-12-07
### Fixed
- Added shared [`ModulePlaceholder`](apps/web/src/components/shell/module-placeholder.tsx) component and exported React default page components across all 11 dashboard placeholder routes (`admin/policies`, `admin/rules`, `admin/users`, `admin/governance`, `agent`, `analytics`, `audit`, `coaching/ask`, `coaching/submit`, `reviewer`, `super-admin/tenants`) so Next.js renders every role-filtered landing page cleanly after login.

## [0.1.20-docker-runtime-fixes] - 2026-12-07
### Fixed
- Fixed full-stack Docker Compose startup and Next.js 14 runtime compatibility:
  - Replaced `minio/minio:latest` with `pgsty/minio:latest` in [`docker-compose.yml`](docker-compose.yml) to resolve Docker Hub pull access failures.
  - Added root [`.dockerignore`](.dockerignore) to keep host `node_modules`, `.next`, `.env`, and `.venv` out of Docker build contexts.
  - Updated [`apps/api/Dockerfile`](apps/api/Dockerfile) and [`apps/web/Dockerfile`](apps/web/Dockerfile) to copy `tsconfig.base.json` before building `@synaprule/shared`, install `openssl` + `ca-certificates` for Prisma Client in `apps/api`, and build `@synaprule/shared` in `apps/web`.
  - Replaced `next.config.ts` with Next.js 14–compatible [`apps/web/next.config.mjs`](apps/web/next.config.mjs).
  - Normalized [`apps/web/src/lib/api-client.ts`](apps/web/src/lib/api-client.ts) (`getApiBaseUrl`) to strip trailing `/api/v1` from `NEXT_PUBLIC_API_URL` without duplicating the API prefix, with test coverage in [`apps/web/tests/shell-auth.test.ts`](apps/web/tests/shell-auth.test.ts).
  - Normalized [`infra/sql/02_configure_app_user.sh`](infra/sql/02_configure_app_user.sh) to LF line endings and added [`.gitattributes`](.gitattributes) (`*.sh text eol=lf`) so PostgreSQL init scripts execute cleanly on Windows checkouts.

## [0.1.19-web-shell-login] - 2026-12-07
### Added
- Set up `apps/web` foundation, authentication UX, and role-filtered dashboard shell (`FR-C.1`–`FR-C.3`, `UC-01`):
  - Configured shadcn/ui (`components.json`), CSS design tokens (`globals.css`), `tailwind.config.ts`, `cn` utility (`src/lib/utils.ts`), and accessible UI primitives in [`apps/web/src/components/ui/`](apps/web/src/components/ui/button.tsx) (`button`, `card`, `input`, `label`, `badge`, `alert`).
  - Implemented cookie-auth HTTP client (`credentials: 'include'`, `NEXT_PUBLIC_API_URL`, `ApiClientError`) in [`apps/web/src/lib/api-client.ts`](apps/web/src/lib/api-client.ts) and role-filtered navigation registry in [`apps/web/src/lib/navigation.ts`](apps/web/src/lib/navigation.ts).
  - Implemented root layout/redirect ([`layout.tsx`](apps/web/src/app/layout.tsx), [`page.tsx`](apps/web/src/app/page.tsx)), accessible [`/login`](apps/web/src/app/login/page.tsx) with password visibility toggle and `423 ACCOUNT_LOCKED` 15-minute lockout alerts, and [`DashboardShell`](apps/web/src/components/shell/dashboard-shell.tsx) / [`(dashboard)/layout.tsx`](apps/web/src/app/(dashboard)/layout.tsx) with role-filtered sidebar navigation and sign-out.
  - Added Vitest tests for cookie API client & role navigation in [`apps/web/tests/shell-auth.test.ts`](apps/web/tests/shell-auth.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-C.3` and `UC-01` marked `Tested`).

## [0.1.18-analytics-risk] - 2026-12-07
### Added
- Implemented `analytics-risk` KPIs (`FR-9.1`, `UC-17`, `ADR-002`):
  - Read-only [`PrismaAnalyticsRepository`](apps/api/src/modules/analytics-risk/repository.ts) executing tenant-scoped aggregate SQL (`FORCE ROW LEVEL SECURITY` via `withTenantTransaction`) across `coaching_check`, `submission`, `flag`, `citation`, `clause`, and `ai_usage_log`.
  - [`AnalyticsRiskService`](apps/api/src/modules/analytics-risk/service.ts), [`AnalyticsRiskController`](apps/api/src/modules/analytics-risk/controller.ts), and `GET /api/v1/analytics/kpis` ([routes.ts](apps/api/src/modules/analytics-risk/routes.ts)) computing `adherencePercentage`, `totalChecks`, `flaggedChecks`, `overrideRatio`, `costPerResolutionUsd`, and `violationsByClause` with `from`/`to` date range and `teamId` filtering, gated by `MANAGER`/`COMPLIANCE_OFFICER`/`TENANT_ADMIN`/`AUDITOR` RBAC.
  - Wired `/api/v1/analytics` in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts); added Supertest unit tests in [`apps/api/tests/unit/analytics-risk.test.ts`](apps/api/tests/unit/analytics-risk.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-9.1` marked `Tested`; `UC-17` marked `In progress`).

## [0.1.17-oversight-workflow] - 2026-12-07
### Added
- Implemented `oversight-audit` override, escalation queue, and reviewer verdict workflow (`FR-4.7`, `FR-7.4`, `FR-7.5`, `FR-7.7`, `UC-11`, `UC-14`, `SRDS Table 5.5` & `Table 5.6`):
  - Added [`PrismaOversightRepository`](apps/api/src/modules/oversight-audit/repository.ts) (`escalation_case` & `verdict` under `FORCE RLS`) and [`OversightService`](apps/api/src/modules/oversight-audit/oversight.service.ts):
    - `POST /api/v1/oversight/overrides` & `POST /api/v1/oversight/flags/:flagId/override`: enforces written justification (`>= 10` chars), blocks `nonOverridable` deterministic flags (`400 NON_OVERRIDABLE_FLAG`), marks `LOW`/`MEDIUM` overrides `OVERRIDDEN`, and routes `HIGH`/`CRITICAL` overrides into `escalation_case` with severity-based `slaDueAt`.
    - Wired `CoachingService` abstention handling ([`apps/api/src/modules/coaching/service.ts`](apps/api/src/modules/coaching/service.ts) & [`repository.ts`](apps/api/src/modules/coaching/repository.ts)) so checks below tenant `confidenceThreshold` (`ABSTAINED`) automatically create an `EscalationCase` with SLA due date.
    - Reviewer escalation queue (`GET /api/v1/oversight/cases`, `GET /api/v1/oversight/cases/:caseId` ordered by `slaDueAt ASC`) and signed human verdicts (`POST /api/v1/oversight/cases/:caseId/verdict` supporting `APPROVE`, `REJECT`, `RETURN` + `feedbackLabel` + SHA-256 `signatureDigest`, restricted strictly to `COMPLIANCE_OFFICER` / `TENANT_ADMIN`).
    - Emits `OVERSIGHT_FLAG_OVERRIDDEN`, `OVERSIGHT_CASE_ESCALATED`, and `OVERSIGHT_VERDICT_RECORDED` ledger events for every state transition (`OVERRIDE`, `ESCALATION_CREATED`, `VERDICT`).
  - Wired `/api/v1/oversight` routes in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts); added Supertest unit tests in [`apps/api/tests/unit/oversight-workflow.test.ts`](apps/api/tests/unit/oversight-workflow.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-4.7`, `FR-7.4`, `FR-7.5`, `FR-7.7` marked `Tested`; `UC-11`, `UC-14` marked `In progress`).

## [0.1.16-coaching] - 2026-12-07
### Added
- Implemented `coaching` module (`FR-5.1`, `FR-5.4`, `FR-5.6`, `FR-5.7`, `UC-09`, `UC-12`, SRDS `Algorithm 1`):
  - `POST /api/v1/checks` and `GET /api/v1/checks/:checkId` in [`apps/api/src/modules/coaching/service.ts`](apps/api/src/modules/coaching/service.ts) and [`apps/api/src/modules/coaching/repository.ts`](apps/api/src/modules/coaching/repository.ts), following SRDS `Algorithm 1`: PII masking, deterministic rule evaluation (`tierUsed: RULES` fast-path), hybrid `tsvector` + `pgvector` candidate search + `/retrieve` re-ranking, `AIGovernanceFacade.runGovernedCompletion`, persistence of `Submission`/`CoachingCheck`/`Flag`/`Citation` rows inside `withTenantTransaction`, idempotency key support, and `COACHING_CHECK_COMPLETED` ledger events (with explicit `TODO` markers for deferred SemanticCache, NLI `sGnd`, and M7 `EscalationCase` creation).
  - `POST /api/v1/coaching/ask` ("Ask the Policy") grounded in retrieved policy clauses with hydrated `CitationDto[]`, politely declining without LLM invocation when `/retrieve` reports `inScope: false` or no clauses match, with localized responses across `en`, `ur`, and `roman_urdu`.
  - Extended [`apps/api/src/modules/policy-management/repository.ts`](apps/api/src/modules/policy-management/repository.ts) and [`service.ts`](apps/api/src/modules/policy-management/service.ts) with `getClausesWithDocumentsByIds` and `searchHybridClauseCandidates` (`tsvector` OR-semantics + `pgvector` cosine ranking) cleanly preserving module boundaries.
  - Wired `/api/v1/checks` and `/api/v1/coaching` routers in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts), plus Supertest unit tests in [`apps/api/tests/unit/coaching.test.ts`](apps/api/tests/unit/coaching.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-5.4`, `FR-5.7` marked `Tested`; `FR-5.1`, `FR-5.6`, `UC-09`, `UC-12` marked `In progress`).

## [0.1.15-rule-engine] - 2026-12-07
### Added
- Implemented `rule-engine` module (`FR-3.5`–`FR-3.7`, `UC-07`, `UC-08`, `ADR-002`):
  - Rule CRUD (`GET/POST /api/v1/rules`, `GET/PATCH/DELETE /api/v1/rules/:ruleId`, `GET/POST /api/v1/rules/:ruleId/versions`) backed by [`PrismaRuleEngineRepository`](apps/api/src/modules/rule-engine/repository.ts) inside `withTenantTransaction` (`FORCE RLS` on `rule`, `rule_version`, `rule_clause`).
  - JSON-Logic expression validation + dry-run safety checks using shared `validateJsonLogic` / `evaluateRuleCondition` / `evaluateRulesBatch` from [`packages/shared`](packages/shared/src/rule-logic/index.ts), and pack/clause ownership verification via `PolicyLookupPort` on [`PolicyManagementService`](apps/api/src/modules/policy-management/service.ts).
  - English and Urdu natural-language rule compilation (`POST /api/v1/rules/compile`) through [`AIGovernanceFacade`](apps/api/src/modules/ai-governance/facade.ts), returning validated `{ logic, referencedFields, suggestedSeverity, explanation, valid }` (or `422 INVALID_COMPILED_RULE`) strictly for human review prior to saving (`FR-3.6`, `SF-01`).
  - Immutable rule versioning, activation (`POST /api/v1/rules/:ruleId/versions/:versionId/activate`), and one-click rollback (`POST /api/v1/rules/:ruleId/rollback`) emitting `RULE_CREATED`, `RULE_ACTIVATED`, and `RULE_ROLLED_BACK` ledger events via [`packages/shared/src/events/index.ts`](packages/shared/src/events/index.ts).
  - Wired `/api/v1/rules` routes in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts), plus Supertest unit tests in [`apps/api/tests/unit/rule-engine.test.ts`](apps/api/tests/unit/rule-engine.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-3.6`, `FR-3.7` marked `Tested`; `FR-3.5`, `UC-07`, `UC-08` marked `In progress`).

## [0.1.14-ai-governance-pipeline] - 2026-12-07
### Added
- Completed the 7-step `AIGovernance` pipeline (`docs/ARCHITECTURE.md` §3, `FR-4.1`, `FR-4.3`–`FR-4.7`):
  - `LLMProvider` contract and HTTP adapters: [`CloudLLMAdapter`](apps/api/src/modules/ai-governance/adapters/cloud-llm.adapter.ts) (OpenAI-compatible `/chat/completions` + token cost estimation) and [`OllamaLLMAdapter`](apps/api/src/modules/ai-governance/adapters/ollama.adapter.ts) (local `/api/chat`, zero external cost) in [`apps/api/src/modules/ai-governance/adapters/llm-provider.ts`](apps/api/src/modules/ai-governance/adapters/llm-provider.ts).
  - [`ModelRouter`](apps/api/src/modules/ai-governance/model-router.ts) enforcing `dataSovereign` local-only execution, automatic fallback across configured providers, automatic local Ollama fallback when paid budget is exhausted, and `SMALL -> LARGE` escalation when `selfConfidence < 0.7` (SRDS `Table 5.7` & `Algorithm 1`).
  - [`DeterministicValidator`](apps/api/src/modules/ai-governance/deterministic-validator.ts) enforcing "rules always win" over AI suggestions, running deterministic `required_field`/`regex`/`numeric_threshold` checks, detecting contradictions with passing rules, and filtering ungrounded `clauseId` citations.
  - [`ConfidenceScorer`](apps/api/src/modules/ai-governance/confidence-scorer.ts) implementing SRDS `Algorithm 2` (`0.30*sRet + 0.25*sRule + 0.20*sCons + 0.25*sGnd`, `0.8x` penalty on removed statements, 2-decimal rounding, and abstention below `tenant.confidenceThreshold`).
  - Wired `runGovernedCompletion` in [`AIGovernanceFacade`](apps/api/src/modules/ai-governance/facade.ts), tenant governance config lookup in [`CostGovernor`](apps/api/src/modules/ai-governance/cost-governor.ts), module exports in [`index.ts`](apps/api/src/modules/ai-governance/index.ts), and env configuration in [`server.ts`](apps/api/src/server.ts).
  - Added fake-adapter unit tests covering routing, fallbacks, deterministic overrides, Algorithm 2 scoring, abstention, unmasking, usage logs, and redacted audit events in [`apps/api/tests/unit/ai-governance-pipeline.test.ts`](apps/api/tests/unit/ai-governance-pipeline.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-4.5`, `FR-4.6` marked `Tested`; `FR-4.1`, `FR-4.7` marked `In progress`).

## [0.1.13-policy-management] - 2026-12-07
### Added
- Implemented `policy-management` module (`FR-1.1`, `FR-1.8`, `UC-05`, `ADR-002`):
  - Policy Pack CRUD (`GET/POST /api/v1/policies/packs`, `GET/PATCH/DELETE /api/v1/policies/packs/:packId`) with RBAC (`TENANT_ADMIN`/`COMPLIANCE_OFFICER` write, tenant roles read) and domain/ledger event emission (`POLICY_PACK_CREATED`).
  - PDF/DOCX document upload (`<= 50 MB`, magic-byte validation, SHA-256 checksum, `multipart/form-data`) stored in MinIO S3 via [`apps/api/src/modules/policy-management/storage.ts`](apps/api/src/modules/policy-management/storage.ts).
  - BullMQ async ingestion queue & worker (`policy-ingestion`) in [`apps/api/src/modules/policy-management/ingestion.queue.ts`](apps/api/src/modules/policy-management/ingestion.queue.ts) driving `UPLOADED -> PARSING -> INDEXED` / `FAILED` transitions (`parseDocument` -> clause persistence -> `embedTexts(..., mode: 'passage')` -> 384-dim `pgvector` `clause.embedding` insert -> status & error tracking) in [`apps/api/src/modules/policy-management/service.ts`](apps/api/src/modules/policy-management/service.ts) and [`apps/api/src/modules/policy-management/repository.ts`](apps/api/src/modules/policy-management/repository.ts).
  - Document status, document list, and clause listing endpoints (`GET /api/v1/policies/documents`, `GET /api/v1/policies/documents/versions/:versionId/status`, `GET /api/v1/policies/documents/versions/:versionId/clauses`) wired in [`apps/api/src/app.ts`](apps/api/src/app.ts) and [`apps/api/src/server.ts`](apps/api/src/server.ts).
  - Added Supertest + mocked AI client test suite in [`apps/api/tests/unit/policy-management.test.ts`](apps/api/tests/unit/policy-management.test.ts).

### Changed
- Aligned `ai-governance` [`apps/api/src/modules/ai-governance/ai-service.client.ts`](apps/api/src/modules/ai-governance/ai-service.client.ts) and [`apps/api/src/modules/ai-governance/facade.ts`](apps/api/src/modules/ai-governance/facade.ts) with [`services/ai/README.md`](services/ai/README.md) (`/parse` multipart upload + `page_count`/`order`, `/embed` `input_type`/`dimension`/`count`, `/retrieve` candidate RRF/rerank payload & `in_scope`/`best_score`/`threshold`) and updated [`apps/api/tests/unit/ai-governance.test.ts`](apps/api/tests/unit/ai-governance.test.ts).
- Updated [`docs/PROGRESS.md`](docs/PROGRESS.md) (`FR-1.1`, `FR-1.8` marked `Tested`; `UC-05` marked `In progress`; cleaned duplicate merge lines).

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

## [0.2.9-ai-minilm-reranker] - 2026-12-07

### Changed (`services/ai` — default re-ranker, ADR-007 update 3)
- Default `RERANK_MODEL` switched from `BAAI/bge-reranker-v2-m3` to `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` (`config.py`, `docker-compose.yml`, `.env.example`). `/retrieve` is now p50 0.32 s / p95 0.42 s instead of 3.15 s / 4.0 s, and container RAM is ~1 GiB instead of ~2.8 GiB. Recall@5 is unchanged (EN 1.000, UR 0.978, Roman-Urdu 0.992; `PR-07` pass).
- `RETRIEVE_SCORE_THRESHOLD` default changed from `0.0005` to `0.05` for the new model's score scale: 100% of off-topic queries rejected, 97% of valid queries accepted.
- Tests, `services/ai/README.md`, `docs/EVALUATION.md` and ADR-007 updated.

### Known issue
- About 3% of valid Urdu/Roman-Urdu questions (mostly multi-clause ones) are declined as out of scope, and MRR is about 0.02 lower than with bge-reranker.

## [0.2.8-ai-rerank-budget] - 2026-12-07

### Changed (`services/ai` — re-ranker latency budget, ADR-007 update 2)
- `RERANK_MAX_CANDIDATES` default lowered from `20` to `5` (`config.py`, `docker-compose.yml`, `.env.example`). `/retrieve` on the dev laptop is now p50 3.15 s / p95 4.0 s instead of ~11 s. Recall@5 is EN 1.000, UR 0.978 and Roman-Urdu 0.992, so `PR-07` still passes.
- `RETRIEVE_SCORE_THRESHOLD` default changed from `0.001` to `0.0005`. With 5 candidates, one valid Roman-Urdu query scores 0.0009; off-topic queries stay at or below 0.0003.
- `_load_cross_encoder` forces a sigmoid (`default_activation_function=nn.Sigmoid()`), so re-rankers that ship an Identity activation (such as the mMARCO MiniLM family) also return `0..1` scores. bge-reranker scores are unchanged.
- `docs/EVALUATION.md` §5: benchmark of the smaller `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` re-ranker (p95 0.37 s, PR-07 pass, best threshold 0.05). The default model is not changed yet.
- `services/ai/README.md` and `docs/EVALUATION.md` updated with the new defaults and latency. The README now notes that the re-rank pool is `max(RERANK_MAX_CANDIDATES, top_k)`.

### Known issue
- `PR-06` (3 s p95 for a full AI check) is still not met on CPU: `/retrieve` alone is 4.0 s at p95, and ~4.5 s for coaching calls with `top_k = 8`.

## [0.2.7-ai-live-eval] - 2026-12-06

### Added (`services/ai` — Docker live test, retrieval benchmark, pipeline tests, API contract)
- `services/ai/.dockerignore`; the `Dockerfile` installs CPU-only PyTorch first (image 2.26 GB, no CUDA wheels) and copies `eval/`.
- `docker-compose.yml` and `.env.example`: `RERANK_MODEL`, `RRF_K`, `RERANK_MAX_CANDIDATES`, `RETRIEVE_TOP_K`, `RETRIEVE_SCORE_THRESHOLD`, `MAX_UPLOAD_BYTES`.
- `GET /health` also returns `rerank_model` and `retrieve_score_threshold`.
- `services/ai/eval/run_retrieval_eval.py`: an RQ1/RQ4 benchmark. It runs in-memory BM25 ('simple', OR semantics) plus e5 dense search, then `POST /retrieve`. It reports Recall@3/5, Hit@5 and MRR per stage and language, the PR-07 verdict, a threshold sweep and CPU latency. `--from-json` re-analyses saved runs.
- `services/ai/eval/out-of-scope-queries.json`: 12 trilingual FR-5.7 negative queries.
- `services/ai/tests/fakes.py`, `test_pipeline_e2e.py` and `test_eval_runner.py`, plus new DOCX-table, whitespace and two-column-PDF cases in `test_parse.py` (42 tests passing).
- `services/ai/README.md`: the integration contract for `apps/api`. `docs/EVALUATION.md`: live benchmark results.

### Changed
- `RETRIEVE_SCORE_THRESHOLD` default changed from `0.50` to `0.001` after live tuning. At 0.50, 53% of valid Roman-Urdu queries were declined; at 0.001, all golden queries are accepted and all off-topic queries rejected. ADR-007 carries an update note.

### Known issue
- On the dev laptop, `POST /retrieve` with `BAAI/bge-reranker-v2-m3` takes ~0.5 s per candidate (p50 11 s for 17 candidates), over the `PR-06` budget of 3 s. A re-ranker or candidate-count decision is pending.

## [0.2.6-ai-retrieve] - 2026-12-06

### Added (`services/ai` — Hybrid Retrieval & Re-Ranking Endpoint + `ADR-007`)
- `docs/DECISIONS.md`: Recorded **ADR-007** standardizing on **`BAAI/bge-reranker-v2-m3`** via `sentence_transformers.CrossEncoder` (`device="cpu"`, `trust_remote_code=False`, default `Sigmoid` `[0, 1]` scores aligned with SRDS `Algorithm 2` `sRet`), preserving existing `ADR-006` (Audit Ledger Chaining).
- `services/ai/app/config.py`: Added configurable retrieval settings (`RERANK_MODEL="BAAI/bge-reranker-v2-m3"`, `RERANK_BATCH_SIZE=16`, `RRF_K=60`, `RERANK_MAX_CANDIDATES=20`, `RETRIEVE_TOP_K=5`, `RETRIEVE_SCORE_THRESHOLD=0.50`).
- `services/ai/app/schemas.py`: Added `RetrieveCandidate`, `RetrieveRequest`, `RetrievedClause`, and `RetrieveResponse` with validation ensuring each candidate carries at least one `keyword_rank` or `vector_rank`.
- `services/ai/app/services/retriever.py`: Implemented `reciprocal_rank_fusion` (merging split/duplicate candidate entries per `clause_id` using min rank per modality) and `RetrievalService` with lazy singleton CPU `CrossEncoder` loading, batched scoring, `top_k` ranking, and `FR-5.7` `in_scope` threshold evaluation.
- `services/ai/app/routers/retrieve.py` & `services/ai/app/main.py`: Added and registered `POST /retrieve`.
- `services/ai/tests/test_retrieve.py`: Added 5 mocked unit/API tests covering RRF fusion/deduplication, lazy CPU singleton initialization (`trust_remote_code=False`), batching, `top_k` re-ranking, `in_scope` vs out-of-scope thresholds (`FR-5.7`), empty candidate handling, and payload validation.
- `docs/PROGRESS.md`: Updated Phase 0 status and marked `FR-1.4`, `FR-1.5`, and `FR-5.7` as `In progress`.

## [0.2.5-eval-golden-queries] - 2026-12-06

### Added (`services/ai` — Multilingual Golden Eval Query Sets)
- `services/ai/eval/demo-bank-golden-queries.json`: Added 30 trilingual (`en`, `ur`, `roman_ur`) evaluation queries (`DB-Q01`–`DB-Q30`, 90 language variants) mapped to `expected_section_nos` covering all 17 clauses (`1.1`–`6.2`) of the **Demo Bank** AML/KYC Policy Pack.
- `services/ai/eval/demo-law-firm-golden-queries.json`: Added 30 trilingual (`en`, `ur`, `roman_ur`) evaluation queries (`DL-Q01`–`DL-Q30`, 90 language variants) mapped to `expected_section_nos` covering all 17 clauses (`1.1`–`6.2`) of the **Demo Law Firm** Conflict-of-Interest Policy Pack.
- `services/ai/tests/test_eval_dataset.py`: Added schema, Urdu/Latin script, 100% policy clause coverage, referential integrity (against `POST /parse`), and zero-PII validation tests for both golden query datasets.
- `docs/PROGRESS.md`: Recorded multilingual golden eval query sets under Phase 0 Setup Status.

## [0.2.4-fixture-wrap] - 2026-12-06

### Fixed (`services/ai` — PDF Fixture Typography)
- `services/ai/tests/fixtures/sample_policy.pdf`: Wrapped clause `3.4.1` on page 2 within 72pt horizontal margins (`max_x1 = 500.5pt <= 595.0pt`) with bold section headings so the PDF renders without right-edge clipping in viewers while preserving identical parsed clauses.

## [0.2.3-policy-packs] - 2026-12-06

### Added (`services/ai` — Synthetic Demo Policy Packs)
- `services/ai/tests/fixtures/policy-packs/demo-bank/demo-bank-aml-kyc-policy.{docx,pdf}`: Created synthetic (no real PII, SRDS Section 2.2.1) Banking AML/KYC policy pack for **Demo Bank** across 6 top-level sections and 17 hierarchical clauses (`1.1`–`6.2`) covering KYC/CNIC format (`#####-#######-#`), PII masking, beneficial ownership (`25 percent`), PEP/EDD (`48 hours`), `PKR 500,000` source-of-funds, `PKR 2,000,000` CTR limits, structuring, tipping-off prohibition, multilingual disclosures, and human MLRO/Compliance Officer final verdicts.
- `services/ai/tests/fixtures/policy-packs/demo-law-firm/demo-law-firm-conflict-of-interest-policy.{docx,pdf}`: Created synthetic (no real PII, SRDS Section 2.2.1) Legal Conflict-of-Interest policy pack for **Demo Law Firm** across 6 top-level sections and 17 hierarchical clauses (`1.1`–`6.2`) covering pre-intake searches, direct adversity, former client matters, lateral hire screening (`5 business days`), unwaivable litigation conflicts, Ethical Walls (`24 hours`), unmasked PII/privilege protection, retainer escrow segregation, and Ethics Partner oversight (`7 years` retention).
- `services/ai/tests/test_policy_packs.py`: Added 6 parameterized tests verifying HTTP 200 parsing via `POST /parse`, exact hierarchical clause numbering (`1.1`–`6.2`), DOCX/PDF structural parity across all 17 clauses per pack, and zero real PII patterns (`SF-08`/`SE-05`).
- `docs/PROGRESS.md`: Recorded synthetic Policy Packs completion and test status under Phase 0 Setup Status.

## [0.2.2-ai-parse] - 2026-12-05

### Added (`services/ai` — Document Parsing Endpoint)
- `services/ai/app/services/parser.py`: Implemented `validate_file_type`, `_extract_pdf_lines` (`PyMuPDF`), `_extract_docx_lines` (`python-docx`, iterating paragraphs and tables in body order), `_match_section_line`, `_split_heading_and_body`, `split_into_clauses`, and `parse_document_bytes` to split policy documents into ordered clause chunks preserving `section_no`, `heading`, `body`, and `order` (`1`, `1.2`, `3.4.1`, `Section X.Y` hierarchy while guarding numeric body phrases and stripping page footers).
- `services/ai/app/routers/parse.py`: Added `POST /parse` accepting `.pdf` and `.docx` multipart uploads streamed up to `MAX_UPLOAD_BYTES` (default 50 MB), returning HTTP `415` on unsupported file types, `413` on oversized uploads, and `422` on empty, corrupt, or textless files.
- `services/ai/app/schemas.py` & `services/ai/app/config.py`: Added `DocumentKind`, `ParsedClause`, `ParseResponse`, and `MAX_UPLOAD_BYTES` (`50 * 1024 * 1024`).
- `services/ai/pyproject.toml`: Added `python-multipart` and constrained `pymupdf>=1.25.0,<1.26.0`.
- `services/ai/tests/fixtures/` & `services/ai/tests/test_parse.py`: Added synthetic fixtures (`sample_policy.docx`, `sample_policy.pdf`, `invalid_sample.txt`) and 6 API/unit tests covering hierarchical numbering, unsupported file rejection, spoofed/corrupt/empty handling, and 50 MB size limit enforcement.
- `docs/PROGRESS.md`: Marked `FR-1.2` as `Tested`, `FR-1.1` as `In progress`, and recorded Phase 0 `POST /parse` completion.

## [0.2.1-ai-embed] - 2026-12-05
### Added
- Implemented `services/ai` embedding service and `POST /embed` endpoint on branch `hamza/ai-service`:
  - Added configurable `EMBEDDING_BATCH_SIZE` (`32` default) in [`services/ai/app/config.py`](services/ai/app/config.py).
  - Implemented `EmbeddingService`, `get_embedding_service`, `reset_embedding_service`, `format_prefixed_texts`, and thread-safe lazy CPU singleton loading for `intfloat/multilingual-e5-small` with mandatory `"query: "` / `"passage: "` prefixes, batch chunking, dimension checks, and L2-normalized 384-dim output in [`services/ai/app/services/embeddings.py`](services/ai/app/services/embeddings.py).
  - Added `EmbedRequest` (`texts[]`, `input_type: "query" | "passage"`) and `EmbedResponse` in [`services/ai/app/schemas.py`](services/ai/app/schemas.py), implemented `POST /embed` in [`services/ai/app/routers/embed.py`](services/ai/app/routers/embed.py), and registered it in [`services/ai/app/main.py`](services/ai/app/main.py).
  - Added 6 mocked unit and endpoint tests in [`services/ai/tests/test_embeddings.py`](services/ai/tests/test_embeddings.py); verified `ruff check .`, `ruff format --check .` (`14 files already formatted`), and `pytest -v` (`9 passed` across `test_embeddings.py` and `test_health.py`).

## [0.2.0-ai-health] - 2026-12-05
### Added
- Implemented Python AI microservice (`services/ai`) base configuration and health endpoint on branch `hamza/ai-service`:
  - Implemented `Settings` and `get_settings` in [`services/ai/app/config.py`](services/ai/app/config.py) using `pydantic-settings` (`SERVICE_NAME`, `APP_VERSION`, `EMBEDDING_MODEL="intfloat/multilingual-e5-small"`, `EMBEDDING_DIM=384` with positive/non-empty validation).
  - Implemented [`services/ai/app/schemas.py`](services/ai/app/schemas.py) (`HealthResponse`), [`services/ai/app/routers/health.py`](services/ai/app/routers/health.py) (`GET /health`), and [`services/ai/app/main.py`](services/ai/app/main.py) (`create_app()` FastAPI factory and router registration).
  - Configured `[tool.pytest.ini_options]` and `[tool.setuptools.packages.find]` in [`services/ai/pyproject.toml`](services/ai/pyproject.toml) alongside [`services/ai/ruff.toml`](services/ai/ruff.toml), and added 3 unit/endpoint tests in [`services/ai/tests/test_health.py`](services/ai/tests/test_health.py).
  - Verified clean lint/formatting (`ruff check .`, `ruff format --check .`) and tests (`pytest -v` — 3 passed) in Python 3.11.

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
