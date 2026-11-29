# SynapRule Demo & Implementation Progress

> **Rule**: Update statuses (`Not started` / `In progress` / `Done` / `Tested`) after every task.
> **Owners**: **Hamza** (`apps/api`, `apps/web`, auth, ledger) · **Zain** (`services/ai`, parsing, embeddings, retrieval, synthetic policy docs).

## Phase 0 Setup Status
- **Monorepo & Folder Structure Scaffold**: Done (config files, Docker setup, module folders, docs created; implementation code pending).

---

## Demo Scope Functional Requirements (FR Checklist)

| FR ID | Module | Requirement Summary | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| FR-C.1 | Common | Email & password login (bcrypt cost >= 12) | Hamza | Not started |
| FR-C.2 | Common | Lock account for 15 min after 5 consecutive failed logins | Hamza | Not started |
| FR-C.3 | Common | Role & tenant RBAC authorization + role-filtered menus | Hamza | Not started |
| FR-C.7 | Common | Record security/compliance actions in tamper-evident ledger | Hamza | Not started |
| FR-1.1 | M1 | Upload PDF/DOCX policy docs (<= 50 MB) into Policy Pack | Hamza / Zain | Not started |
| FR-1.2 | M1 | Structure-aware clause parsing preserving section numbers/headings | Zain | Not started |
| FR-1.3 | M1 | Index clauses with BM25/tsvector + multilingual dense embeddings (`pgvector`) | Zain | Not started |
| FR-1.4 | M1 | Hybrid search + re-ranking returning top-k clauses with scores | Zain | Not started |
| FR-1.5 | M1 | Urdu / Roman-Urdu queries retrieving English clauses | Zain | Not started |
| FR-1.8 | M1 | Display document processing status & errors | Hamza | Not started |
| FR-3.1 | M3 | Platform Super Admin create/suspend/reactivate tenants | Hamza | Not started |
| FR-3.2 | M3 | PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) on all tenant tables | Hamza | Not started |
| FR-3.5 | M3 | Visual condition-action rule builder (`json-logic-js`) | Hamza | Not started |
| FR-3.6 | M3 | Compile English/Urdu rule into JSON-Logic + validate for human review | Hamza | Not started |
| FR-3.7 | M3 | Rule versioning + one-click rollback | Hamza | Not started |
| FR-4.1 | M4 | Tiered model routing (rules -> cache -> small/local -> large LLM) | Hamza | Not started |
| FR-4.2 | M4 | Daily/monthly tenant cost ceilings + `ai_usage_log` tracking | Hamza | Not started |
| FR-4.5 | M4 | Deterministic validation cross-checking AI suggestions | Hamza | Not started |
| FR-4.6 | M4 | Cited flags with plain-language reason & confidence score | Hamza | Not started |
| FR-4.7 | M4 | Abstention & escalation when confidence < tenant threshold | Hamza | Not started |
| FR-4.9 | M4 | Reversible PII tokenization (CNIC, PK phone, PK IBAN, Luhn cards, names) | Hamza | Not started |
| FR-5.1 | M5 | Submit task forms through web UI for in-line coaching feedback | Hamza | Not started |
| FR-5.4 | M5 | Multilingual input/response (partial: EN / UR / Roman-Urdu) | Hamza / Zain | Not started |
| FR-5.6 | M5 | "Ask the Policy" copilot grounded in tenant Policy Pack with citations | Hamza / Zain | Not started |
| FR-5.7 | M5 | Politely decline out-of-scope policy questions | Hamza / Zain | Not started |
| FR-7.1 | M7 | Append-only SHA-256 hash-chained ledger (`Algorithm 3`) | Hamza | Not started |
| FR-7.2 | M7 | Ledger hash chain & Merkle checkpoint verifier (`GET /audit/ledger/verify`) | Hamza | Not started |
| FR-7.4 | M7 | Agent flag override requiring written justification | Hamza | Not started |
| FR-7.5 | M7 | High/critical overrides routed to compliance officer queue with SLA | Hamza | Not started |
| FR-7.7 | M7 | Reviewer signed verdict (`approve`/`reject`/`return`); AI never decides | Hamza | Not started |
| FR-9.1 | M9 | Manager KPIs (partial: adherence %, violations by clause, override ratio) | Hamza | Not started |

---

## Demo Scope Use Cases (UC Checklist)

| UC ID | Use Case | Scope | Owner | Status |
| :--- | :--- | :--- | :--- | :--- |
| UC-01 | Log In (email/password, lockout, 30m session) | Full (no SSO) | Hamza | Not started |
| UC-02 | Provision Tenant | Partial (no sector clone/email) | Hamza | Not started |
| UC-03 | Configure AI Governance & Budgets | Full | Hamza | Not started |
| UC-05 | Upload & Ingest Policy Pack | Partial (no injection scan/KG) | Zain / Hamza | Not started |
| UC-07 | Author Compliance Rule | Full | Hamza | Not started |
| UC-08 | Simulate & Activate Rule | Partial (activation/rollback only) | Hamza | Not started |
| UC-09 | Submit Task for Coaching Check | Partial (online + rules/AI/ledger) | Hamza / Zain | Not started |
| UC-11 | Override Flag / Escalate | Partial (in-app notifications) | Hamza | Not started |
| UC-12 | Ask the Policy | Partial (text, no voice/cache) | Zain / Hamza | Not started |
| UC-14 | Review Escalated Case | Partial (queue + signed verdict) | Hamza | Not started |
| UC-17 | View Analytics & Risk Dashboards | Partial (`FR-9.1` KPIs only) | Hamza | Not started |
| UC-18 | Verify Ledger & Export Exam Pack | Partial (`FR-7.1`/`FR-7.2` verify only) | Hamza | Not started |
