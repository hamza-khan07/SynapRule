# SynapRule Architecture Overview

Reference specification: [`docs/srds/SynapRule-SRDsFinal.pdf`](srds/SynapRule-SRDsFinal.pdf) (Section 5).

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
    CO -->|"All AI Calls"| AIG["ai-governance (Facade)"]
    PM -->|"Embeddings & Retrieval"| AIG
    RE -->|"NL Compilation"| AIG

    AIG -->|"HTTP/JSON"| AISvc["services/ai (FastAPI Python 3.11)"]
    AIG -->|"LLMProvider Adapters"| LLM["Cloud LLM API / Local Ollama"]

    TI & PM & RE & CO & OA & AR & AIG -->|"Prisma + RLS (app_user)"| PG["PostgreSQL 16 + pgvector"]
    TI & CO --> Redis["Redis 7 (Sessions, Queues)"]
    PM --> MinIO["MinIO (S3 Object Storage)"]
```

## 2. Request & Tenant Context Flow

```mermaid
sequenceDiagram
    participant Client as "Client (apps/web)"
    participant GW as "API Gateway + Auth"
    participant TI as "tenancy-identity"
    participant Mod as "Domain Service"
    participant DB as "PostgreSQL (app_user + RLS)"
    participant Bus as "DomainEventBus"
    participant OA as "oversight-audit"

    Client->>GW: HTTP Request (httpOnly JWT Cookie)
    GW->>TI: Verify JWT + Redis 30m sliding session
    TI-->>GW: Authenticated Principal (userId, tenantId, role)
    GW->>Mod: Execute Use Case with TenantContext
    Mod->>DB: BEGIN; set_config('app.current_tenant', tenantId, true)
    DB-->>Mod: Tenant-isolated rows via FORCE RLS
    Mod->>DB: COMMIT
    Mod-->>Bus: Emit typed DomainEvent (e.g. LOGIN_SUCCESS)
    Bus-->>OA: Append hash-chained ledger_entry (SERIALIZABLE)
    GW-->>Client: JSON Response (X-Request-Id, zero raw PII/stack traces)
```

## 3. AI Governance Pipeline (`AIGovernance` Facade)

```mermaid
flowchart TD
    In["Core Domain AI Request"] --> PII["1. PIIShield.mask (CNIC, PK Phone, IBAN, Luhn Card, Names)"]
    PII --> Cost["2. CostGovernor.check (Daily/Monthly Tenant Ceilings)"]
    Cost --> Route["3. ModelRouter Strategy (Cloud / Local Ollama)"]
    Route -->|"Primary Failure or Data-Sovereign"| Fallback["Fallback LLMProvider Adapter"]
    Route --> Val["4. DeterministicValidator (Rules Always Win)"]
    Fallback --> Val
    Val --> Conf["5. ConfidenceScorer + Abstention Check"]
    Conf --> Unmask["6. PIIShield.unmask (Restore Tokens)"]
    Unmask --> Log["7. Write ai_usage_log + Return Advisory Output"]
```

## 4. Demo Entity Data Model (Phase 0 Scope)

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
    tenant ||--o{ ledger_checkpoint : checkpoints
    tenant ||--o{ ai_usage_log : logs
    users ||--o{ notification : receives
```
