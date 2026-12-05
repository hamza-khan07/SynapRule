# SynapRule Architecture Overview

Reference specification: [`docs/srds/SynapRule-FinalSRDs.pdf`](srds/SynapRule-FinalSRDs.pdf) (Word source: [`docs/srds/SynapeRule-FinalSRDS.docx`](srds/SynapeRule-FinalSRDS.docx)), Section 5.

## 1. Modular Monolith & Service Map

```mermaid
flowchart LR
    Web["apps/web (Next.js App Router)"] -->|"HTTPS + Cookie JWT /api/v1"| Gateway["apps/api (Express Gateway)"]
    Gateway --> TI["tenancy-identity"]
    Gateway --> PM["policy-management"]
    Gateway --> RE["rule-engine"]
    Gateway --> CO["coaching"]
    Gateway --> OA["oversight-audit"]
    Gateway --> AR["analytics-risk"]

    TI -.->|"DomainEventBus"| OA
    CO -.->|"Public Index Interface"| RE
    CO -->|"All AI Calls"| AIG["ai-governance (Facade + LLMProvider Adapters)"]
    PM -->|"Embeddings & Retrieval"| AIG
    RE -->|"NL Compilation"| AIG

    AIG -->|"HTTP/JSON (Docker internal)"| AISvc["services/ai (FastAPI Python 3.11, stateless, no LLM calls)"]
    AIG -->|"Cloud Adapter (HTTPS)"| CloudLLM["Commercial LLM API (masked prompts)"]
    AIG -->|"Ollama Adapter (HTTP :11434)"| Ollama["Local Ollama LLM (optional)"]

    TI & PM & RE & CO & OA & AR & AIG -->|"Prisma + FORCE RLS (app_user)"| PG["PostgreSQL 16 + pgvector (384-dim, tsvector)"]
    AISvc -->|"app_user / FORCE RLS"| PG
    TI & CO & AIG & AISvc --> Redis["Redis 7 (Sessions, Cache, Queues)"]
    PM & AISvc --> MinIO["MinIO (S3 Object Storage)"]
```

## 2. Request & Tenant Context Flow

```mermaid
sequenceDiagram
    participant Client as "Client (apps/web)"
    participant GW as "API Gateway + Auth"
    participant TI as "tenancy-identity"
    participant Mod as "Domain Service"
    participant DB as "PostgreSQL (app_user + FORCE RLS)"
    participant Bus as "DomainEventBus"
    participant OA as "oversight-audit"

    Client->>GW: HTTP Request (/api/v1/*, httpOnly JWT Cookie)
    GW->>TI: Verify JWT (token_version) + Redis 30m sliding session
    Note right of TI: Pre-auth email lookup uses SECURITY DEFINER auth_lookup_user
    TI-->>GW: Authenticated Principal (userId, tenantId, role)
    GW->>Mod: Execute Use Case with TenantContext
    Mod->>DB: BEGIN; set_config('app.current_tenant', tenantId, true)
    DB-->>Mod: Tenant-isolated rows via FORCE RLS (direct tenant_id)
    Mod->>DB: COMMIT
    Mod-->>Bus: Emit typed DomainEvent (e.g. LOGIN_SUCCESS)
    Bus-->>OA: BEGIN; pg_advisory_xact_lock -> append redacted ledger_entry (app_user INSERT only)
    GW-->>Client: JSON Response (X-Request-Id, zero raw PII/stack traces)
```

## 3. AI Governance Pipeline (`AIGovernance` Facade)

```mermaid
flowchart TD
    In["Core Domain AI Request"] --> PII["1. PIIShield.mask (CNIC, PK Phone, IBAN, Luhn Card, Names)"]
    PII --> Cost["2. CostGovernor.check (Daily/Monthly Tenant Ceilings)"]
    Cost --> Route["3. ModelRouter Strategy (Cloud API / Local Ollama :11434)"]
    Route -->|"Primary Failure or Data-Sovereign"| Fallback["Fallback LLMProvider Adapter"]
    Route --> Val["4. DeterministicValidator (Rules Always Win)"]
    Fallback --> Val
    Val --> Conf["5. ConfidenceScorer + Abstention Check (confidence_threshold)"]
    Conf --> Unmask["6. PIIShield.unmask (Restore Tokens)"]
    Unmask --> Log["7. Write ai_usage_log + Redacted Ledger Entry"]
```

## 4. Demo Entity Data Model (Phase 0 Scope)

All tenant-owned tables below (including child and join tables such as `document_version`, `clause`, `rule_version`, `rule_clause`, `coaching_check`, `flag`, `citation`, `escalation_case`, `verdict`, `ledger_entry`, `ledger_checkpoint`, and `notification`) carry `tenant_id` directly and enforce PostgreSQL `FORCE ROW LEVEL SECURITY` (`SRDS 5.3.1`). Shared global lookup `role` omits `tenant_id`, while Platform Super Admins belong to the reserved `'platform'` tenant.

- **Key Schema Details (`SRDS Section 5.3.2` / `Figures 5.8–5.10`)**:
  - `tenant`: `slug` (`UK`), `domain` (`UK`), `confidence_threshold`, `budget_daily`, `budget_monthly`, `data_sovereign`.
  - `users`: `failed_login_attempts`, `locked_until` (`FR-C.2`), `token_version` (`SE-11`).
  - `clause`: `embedding vector(384)` (`intfloat/multilingual-e5-small`), generated `search_vector tsvector` (`'simple'`).
  - `ledger_entry`: composite `PK (tenant_id, seq)`, nullable `actor_user_id` (`NULL` for system events), PII-redacted `payload jsonb`, `payload_hash`, `prev_hash`, `hash`, protected by `BEFORE UPDATE OR DELETE` trigger (`SE-07`).
  - `ledger_checkpoint`: composite `PK (tenant_id, up_to_seq)`, `merkle_root char(64)`, written every `1,000` entries per tenant (`FR-7.2`, `Algorithm 3`).

```mermaid
erDiagram
    tenant ||--o{ users : owns
    tenant ||--o{ team : owns
    role ||--o{ users : assigned
    team ||--o{ users : contains
    tenant ||--o{ policy_pack : owns
    policy_pack ||--o{ policy_document : contains
    policy_document ||--o{ document_version : versions
    document_version ||--o{ clause : splits
    policy_pack ||--o{ rule : defines
    rule ||--o{ rule_version : versions
    rule_version ||--o{ rule_clause : cites
    clause ||--o{ rule_clause : cited_by
    tenant ||--o{ submission : owns
    users ||--o{ submission : creates
    submission ||--o{ coaching_check : checked_by
    coaching_check ||--o{ flag : raises
    flag ||--o{ citation : supported_by
    clause ||--o{ citation : referenced_by
    flag ||--o| escalation_case : escalates_to
    escalation_case ||--o| verdict : decided_by
    tenant ||--o{ ledger_entry : appends
    ledger_checkpoint }o--o{ ledger_entry : covers_1000
    tenant ||--o{ ai_usage_log : logs
    users ||--o{ notification : receives
```
