# SynapRule 30% Demo Scope vs. Deferred Scope

## 1. In-Scope for the 30% Demo
- **Common (`FR-C.1`, `C.2`, `C.3`, `C.7`)**: Bcrypt login, 5-attempt 15-minute lockout, 30-min inactivity session, RBAC middleware & role-filtered navigation, automatic ledger recording for auth & compliance events.
- **M1 Ingestion & Retrieval (`FR-1.1`–`1.5`, `1.8`)**: PDF/DOCX upload into Policy Packs, structure-aware clause chunking, `tsvector` + `multilingual-e5-small` `pgvector` indexing, hybrid search + re-ranking supporting English, Urdu, and Roman-Urdu queries, document status tracking.
- **M3 Multi-Tenancy & Rules (`FR-3.1`, `3.2`, `3.5`, `3.6`, `3.7`)**: Tenant lifecycle management, PostgreSQL `FORCE ROW LEVEL SECURITY`, visual + NL-to-JSON-Logic rule authoring (`json-logic-js`), rule versioning & rollback.
- **M4 AI Governance (`FR-4.1`, `4.2`, `4.5`, `4.6`, `4.7`, `4.9`)**: `AIGovernance` facade, cloud/Ollama adapters with fallback, cost ceilings & `ai_usage_log`, deterministic rule reconciliation, cited/scored flags, confidence abstention/escalation, reversible PII shield.
- **M5 Coaching (`FR-5.1`, `5.4` partial, `5.6`, `5.7`)**: Online web task form with in-line coaching, EN/UR/Roman-Urdu switcher, grounded "Ask the Policy" chat declining out-of-scope queries.
- **M7 Oversight & Audit (`FR-7.1`, `7.2`, `7.4`, `7.5`, `7.7`)**: Append-only SHA-256 hash-chained ledger + Merkle checkpoints (`Algorithm 3`), ledger verifier, justified overrides, high/critical escalation queue, human-signed verdicts.
- **M9 Analytics (`FR-9.1` partial)**: Basic adherence %, clause violations, and override ratio KPIs.

## 2. Explicitly Deferred (Out of 30% Demo Scope)
Kept out of current implementation while preserving clean module/extension seams:
- **Enterprise Auth & Security Add-ons**: SAML 2.0 / OIDC SSO (`FR-C.1` SSO), TOTP 2FA, password-reset email (`FR-C.5`), prompt-injection/poisoning scanner (`FR-4.10`), CI red-team harness (`FR-4.11`).
- **Offline, Voice & Browser Channels**: PWA Service Worker / IndexedDB offline sync (`FR-5.2`, `5.3`), STT/TTS voice (`FR-5.5`), Compliance Lens browser extension (`FR-5.8`, `5.9`), dynamic checklists (`FR-5.10`), JS widget (`FR-10.4`), MCP server (`FR-10.6`).
- **Policy Change, Knowledge Graph & Simulation**: Semantic policy diff & "What Changed" (`FR-1.6`, `1.7`), regulator RSS feeds (`FR-1.9`), entire Module 2 Knowledge Graph & NLI contradictions (`FR-2.1`–`2.8`), shadow-mode simulator (`FR-3.8`), sector template cloning & bundle export (`FR-3.3`, `3.4`).
- **Multimodal Evidence & Fraud**: OCR, ELA forensics, perceptual hash, call transcript analysis, sanctions watchlist screening (`FR-6.1`–`6.7`).
- **Audit Extras**: Exam Pack archive export (`FR-7.3`), AI case brief (`FR-7.6`), verdict feedback loop (`FR-7.8`), policy attestations (`FR-7.9`), anonymous whistleblower portal (`FR-7.10`, `7.11`).
- **Learning Academy & Advanced Analytics/Integrations**: Entire Module 8 (`FR-8.1`–`8.6`), dynamic risk scoring, Isolation Forest anomalies, forecasting, text-to-SQL, health score (`FR-9.2`–`9.7`), API keys, HMAC webhooks, Slack/Teams/SMS/SMTP dispatchers, vendor portal (`FR-10.1`–`10.8`).
