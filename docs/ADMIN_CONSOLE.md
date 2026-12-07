# Admin Console (`apps/web`)

The admin console is the web UI for **Platform Super Admins** and **Tenant Admins**. It sits on the existing
Next.js 14 App Router shell, cookie-auth `apiClient` and `@synaprule/shared` schemas. Every form is
validated client-side with the same Zod schema the API enforces.

## Data honesty

Each module header shows where its data comes from:

| Pill | Meaning |
| :--- | :--- |
| **Live** | Loaded from the SynapRule API. Mutations call real endpoints. |
| **Preview data** | The backend endpoint does not exist yet. Synthetic records from [`src/lib/preview`](../apps/web/src/lib/preview/index.ts) are shown, and changes are applied to the page only. Toasts say "Not saved" and name the missing endpoint. |

Preview data is synthetic only: `*.synaprule.local` addresses and no real PII (SF-08). Nothing in the console
fakes a successful backend write.

## Modules

| Route | Roles | Data | What it does |
| :--- | :--- | :--- | :--- |
| `/overview` | Super admin, tenant admin | Live | Super admin: tenant counts, recently added tenants, service health (`GET /api/v1/health`). Tenant admin: KPIs and most-violated clauses (`GET /api/v1/analytics/kpis`), rule and pack counts, quick actions. |
| `/super-admin/tenants` | Super admin | Live | Tenant Management: stats, search, status and sector filters, details drawer, create tenant (with first admin), suspend/reactivate with confirmation and ledger reason. |
| `/admin/users` | Super admin, tenant admin, manager | Live (tenant), preview (super admin) | Admin Users: stats, search, role and status filters, add/edit user with role and permission matrix, activate/deactivate. |
| `/admin/policies` | Tenant admin, compliance officer | Live | Drag-and-drop PDF/DOCX upload (≤ 50 MB) with real upload progress, live pipeline status (Uploaded → Queued → Processing → Completed / Failed) polled every 2.5 s, library filters (pack, status, date), document drawer with errors, version history, clause preview and retry. |
| `/admin/rules` | Tenant admin¹ | Live | Rule library with status, pack and severity filters. |
| `/admin/rules/new` | Tenant admin¹ | Live | Visual JSON-Logic builder (nested all/any groups, negation, 13 operators) with a split-screen live JSON-Logic preview and a local test runner; natural-language compiler (`POST /api/v1/rules/compile`) with review-before-save; save as draft or save and activate. |
| `/admin/rules/[ruleId]` | Tenant admin¹ | Live | Version history timeline with the active version marked, compare any two versions (property table and line diff), activate, rollback with confirmation and reason, edit as a new version, delete. |
| `/admin/governance` | Super admin (any tenant), tenant admin | Live limits, preview spend | Budget meters (consumed, remaining, limit) with warnings at 80 %, 14-day spend chart with daily-limit line, month-end projection, limit editing, confidence-threshold slider and numeric input with presets and explanation, data sovereignty, save/reset with confirmation. |
| `/settings` | Everyone | Live | Profile from the session, session security policy, local interface preferences, API endpoint. |

¹ Compliance officers may also author rules (the API allows it), but their menu doesn't list Rules yet.

Shell: collapsible sidebar (state saved in `localStorage`), mobile drawer, breadcrumb, a command palette
(<kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>) for pages and actions, notifications popover and profile menu.

## Backend integration gaps

These need API work before the matching UI can go live. The UI marks each one with a `TODO(FR-x.y)` comment.

| ID | Needed endpoint / field | Used by | Current behaviour |
| :--- | :--- | :--- | :--- |
| G-1 | `GET /api/v1/admin/users` (cross-tenant directory for the platform tenant) and `users-roles` in the super admin's `allowedMenus` | Admin Users (super admin) | Preview directory; the sidebar adds the entry for super admins client-side. |
| G-2 | `POST /api/v1/users`, `PATCH /api/v1/users/:id` (`role`, `isActive`) | Admin Users | Add, edit and activate/deactivate are applied locally and marked "Unsaved". |
| G-3 | `lastLoginAt` on `UserDto` | Admin Users | Live rows show "Not tracked". |
| G-4 | `GET` / `PUT /api/v1/governance/settings` returning `AiGovernanceSettingsDto` (`spentToday`, `spentMonth`); super admin needs a `tenantId` parameter | Governance | Limits come live from `GET /api/v1/tenants/:id`; spend is preview; saving applies to the page only. |
| G-5 | Daily spend series from `ai_usage_log` (e.g. `GET /api/v1/governance/usage?days=14`) | Governance chart | Synthetic but internally consistent series. |
| G-6 | Tenant `plan`, primary admin email, and a `PENDING` status | Tenant Management | Columns show sector and AI budget instead; the Pending stat shows "—" because provisioning is synchronous. |
| G-7 | `createdBy` and `changeSummary` on `RuleVersionDto` | Rule version history | Author shows "Author in audit ledger"; the change summary is computed client-side by diffing versions. |
| G-8 | Notification feed (e.g. `GET /api/v1/notifications`) | Top bar | Empty state that says notifications are not connected yet. |
| G-9 | Retry endpoint for failed ingestion | Policies | Retry re-uploads the file as a new version (`-retry-N` label). |
| G-10 | Policy listing across all packs | Policies | The console loads each pack's documents and merges them. Policies are not available to the platform tenant, so "filter by tenant" is "filter by policy pack". |

## Local development

```powershell
pnpm --filter @synaprule/web exec next dev -p 3005
```

To call the API through the dev server (same-origin cookies), set `API_PROXY_TARGET=http://localhost:4000`
and `NEXT_PUBLIC_API_URL=http://localhost:3005`. `next.config.mjs` then rewrites `/api/v1/*` to the API.
The Docker `web` image needs a rebuild to pick up console changes:

```powershell
docker compose up -d --build web
```

## Design system

- Tokens live in [`globals.css`](../apps/web/src/app/globals.css) and [`tailwind.config.ts`](../apps/web/tailwind.config.ts): canvas `#F5F6F8`, ink `#0F1B2D`, accent `#2F49D1`, a reserved status palette (success, warning, danger, info, neutral) and three elevation levels (`panel`, `raised`, `overlay`).
- Type is IBM Plex Sans and IBM Plex Mono, loaded with `next/font`.
- Primitives are in [`src/components/ui`](../apps/web/src/components/ui); admin building blocks (page header, stat strip, panels, empty and error states, status badges, confirm dialog, charts) are in [`src/components/admin`](../apps/web/src/components/admin).
- Status is always shown as an icon or dot plus a label, never as color alone. Motion respects `prefers-reduced-motion`.
