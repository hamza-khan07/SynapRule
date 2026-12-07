import {
  CheckStatus,
  DocumentStatus,
  FeedbackLabel,
  LedgerEventType,
  ModelTier,
  RoleName,
  Severity,
  TenantStatus,
  VerdictDecision,
} from '../enums/index.js';

/**
 * Typed domain event name constants for the in-process DomainEventBus (SRDS ADR-002).
 */
export const DomainEventTypes = {
  AUTH_LOGIN_SUCCEEDED: 'auth.login_succeeded',
  AUTH_LOGIN_FAILED: 'auth.login_failed',
  AUTH_ACCOUNT_LOCKED: 'auth.account_locked',
  TENANT_CREATED: 'tenant.created',
  TENANT_STATUS_CHANGED: 'tenant.status_changed',
  USER_CREATED: 'user.created',
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_DEACTIVATED: 'user.deactivated',
  GOVERNANCE_SETTINGS_UPDATED: 'governance.settings_updated',
  POLICY_DOCUMENT_UPLOADED: 'policy.document_uploaded',
  POLICY_DOCUMENT_INDEXED: 'policy.document_indexed',
  POLICY_DOCUMENT_FAILED: 'policy.document_failed',
  RULE_CREATED: 'rule.created',
  RULE_ACTIVATED: 'rule.activated',
  RULE_ROLLED_BACK: 'rule.rolled_back',
  COACHING_CHECK_COMPLETED: 'coaching.check_completed',
  OVERSIGHT_FLAG_OVERRIDDEN: 'oversight.flag_overridden',
  OVERSIGHT_CASE_ESCALATED: 'oversight.case_escalated',
  OVERSIGHT_VERDICT_RECORDED: 'oversight.verdict_recorded',
  AUDIT_LEDGER_VERIFIED: 'audit.ledger_verified',
} as const;

export type DomainEventType = (typeof DomainEventTypes)[keyof typeof DomainEventTypes];

/**
 * Strongly typed payload definitions keyed by `DomainEventType`.
 */
export interface DomainEventPayloadMap {
  [DomainEventTypes.AUTH_LOGIN_SUCCEEDED]: {
    userId: string;
    role: RoleName;
  };
  [DomainEventTypes.AUTH_LOGIN_FAILED]: {
    userId: string | null;
    failedAttempts: number;
  };
  [DomainEventTypes.AUTH_ACCOUNT_LOCKED]: {
    userId: string;
    lockedUntil: string;
    failedAttempts: number;
  };
  [DomainEventTypes.TENANT_CREATED]: {
    createdTenantId: string;
    slug: string;
    domain: string;
  };
  [DomainEventTypes.TENANT_STATUS_CHANGED]: {
    targetTenantId: string;
    previousStatus: TenantStatus;
    newStatus: TenantStatus;
    reason?: string;
  };
  [DomainEventTypes.USER_CREATED]: {
    userId: string;
    role: RoleName;
    teamId: string | null;
  };
  [DomainEventTypes.USER_ROLE_CHANGED]: {
    userId: string;
    previousRole: RoleName;
    newRole: RoleName;
    tokenVersion: number;
  };
  [DomainEventTypes.USER_DEACTIVATED]: {
    userId: string;
    tokenVersion: number;
  };
  [DomainEventTypes.GOVERNANCE_SETTINGS_UPDATED]: {
    budgetDaily: number;
    budgetMonthly: number;
    confidenceThreshold: number;
    dataSovereign: boolean;
  };
  [DomainEventTypes.POLICY_DOCUMENT_UPLOADED]: {
    documentId: string;
    documentVersionId: string;
    policyPackId: string;
    title: string;
  };
  [DomainEventTypes.POLICY_DOCUMENT_INDEXED]: {
    documentId: string;
    documentVersionId: string;
    clauseCount: number;
  };
  [DomainEventTypes.POLICY_DOCUMENT_FAILED]: {
    documentId: string;
    documentVersionId: string;
    status: Extract<DocumentStatus, 'QUARANTINED' | 'FAILED'>;
    reason: string;
  };
  [DomainEventTypes.RULE_CREATED]: {
    ruleId: string;
    ruleVersionId: string;
    policyPackId: string;
    versionNumber: number;
    taskType: string;
  };
  [DomainEventTypes.RULE_ACTIVATED]: {
    ruleId: string;
    ruleVersionId: string;
    versionNumber: number;
    supersededVersionId: string | null;
  };
  [DomainEventTypes.RULE_ROLLED_BACK]: {
    ruleId: string;
    fromVersionId: string;
    toVersionId: string;
    reason?: string;
  };
  [DomainEventTypes.COACHING_CHECK_COMPLETED]: {
    submissionId: string;
    checkId: string;
    checkStatus: CheckStatus;
    tierUsed: ModelTier;
    confidence: number;
    abstained: boolean;
    flagCount: number;
  };
  [DomainEventTypes.OVERSIGHT_FLAG_OVERRIDDEN]: {
    flagId: string;
    submissionId: string;
    severity: Severity;
    escalated: boolean;
    escalationCaseId: string | null;
  };
  [DomainEventTypes.OVERSIGHT_CASE_ESCALATED]: {
    caseId: string;
    flagId: string;
    severity: Severity;
    level: number;
    assigneeId: string | null;
    slaDueAt: string;
  };
  [DomainEventTypes.OVERSIGHT_VERDICT_RECORDED]: {
    caseId: string;
    verdictId: string;
    submissionId: string;
    decision: VerdictDecision;
    feedbackLabel: FeedbackLabel | null;
  };
  [DomainEventTypes.AUDIT_LEDGER_VERIFIED]: {
    fromSeq: number;
    toSeq: number;
    intact: boolean;
    entriesChecked: number;
    firstBrokenSeq: number | null;
  };
}

export interface DomainEventEnvelope<TType extends DomainEventType> {
  eventId: string;
  type: TType;
  tenantId: string;
  actorUserId: string | null;
  occurredAt: string;
  correlationId?: string;
  payload: DomainEventPayloadMap[TType];
}

export type DomainEventByType<TType extends DomainEventType> = DomainEventEnvelope<TType>;

export type DomainEvent = {
  [K in DomainEventType]: DomainEventEnvelope<K>;
}[DomainEventType];

export type DomainEventHandler<TType extends DomainEventType = DomainEventType> = (
  event: DomainEventByType<TType>,
) => void | Promise<void>;

export interface DomainEventBusPort {
  publish<TType extends DomainEventType>(event: DomainEventByType<TType>): Promise<void>;
  subscribe<TType extends DomainEventType>(
    type: TType,
    handler: DomainEventHandler<TType>,
  ): () => void;
}

export interface CreateDomainEventInput<TType extends DomainEventType> {
  type: TType;
  tenantId: string;
  actorUserId: string | null;
  payload: DomainEventPayloadMap[TType];
  eventId?: string;
  occurredAt?: string;
  correlationId?: string;
}

function generateEventId(): string {
  const maybeCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof maybeCrypto?.randomUUID === 'function') {
    return maybeCrypto.randomUUID();
  }
  // Fallback RFC4122 v4-shaped identifier when crypto.randomUUID is unavailable
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Creates a timestamped, uniquely identified typed domain event envelope.
 */
export function createDomainEvent<TType extends DomainEventType>(
  input: CreateDomainEventInput<TType>,
): DomainEventByType<TType> {
  return {
    eventId: input.eventId ?? generateEventId(),
    type: input.type,
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    ...(input.correlationId !== undefined ? { correlationId: input.correlationId } : {}),
    payload: input.payload,
  };
}

/**
 * Maps a domain event to its corresponding append-only audit ledger event type.
 */
export function mapDomainEventToLedgerEventType(event: DomainEvent): LedgerEventType {
  switch (event.type) {
    case DomainEventTypes.AUTH_LOGIN_SUCCEEDED:
      return LedgerEventType.LOGIN_SUCCESS;
    case DomainEventTypes.AUTH_LOGIN_FAILED:
      return LedgerEventType.LOGIN_FAILED;
    case DomainEventTypes.AUTH_ACCOUNT_LOCKED:
      return LedgerEventType.ACCOUNT_LOCKED;
    case DomainEventTypes.TENANT_CREATED:
      return LedgerEventType.TENANT_CREATED;
    case DomainEventTypes.TENANT_STATUS_CHANGED:
      return event.payload.newStatus === TenantStatus.SUSPENDED
        ? LedgerEventType.TENANT_SUSPENDED
        : LedgerEventType.TENANT_REACTIVATED;
    case DomainEventTypes.USER_CREATED:
      return LedgerEventType.USER_CREATED;
    case DomainEventTypes.USER_ROLE_CHANGED:
      return LedgerEventType.USER_ROLE_CHANGED;
    case DomainEventTypes.USER_DEACTIVATED:
      return LedgerEventType.USER_DEACTIVATED;
    case DomainEventTypes.GOVERNANCE_SETTINGS_UPDATED:
      return LedgerEventType.SETTINGS_CHANGED;
    case DomainEventTypes.POLICY_DOCUMENT_UPLOADED:
      return LedgerEventType.POLICY_UPLOADED;
    case DomainEventTypes.POLICY_DOCUMENT_INDEXED:
      return LedgerEventType.POLICY_INDEXED;
    case DomainEventTypes.POLICY_DOCUMENT_FAILED:
      return event.payload.status === DocumentStatus.QUARANTINED
        ? LedgerEventType.POLICY_QUARANTINED
        : LedgerEventType.POLICY_FAILED;
    case DomainEventTypes.RULE_CREATED:
      return LedgerEventType.RULE_CREATED;
    case DomainEventTypes.RULE_ACTIVATED:
      return LedgerEventType.RULE_ACTIVATED;
    case DomainEventTypes.RULE_ROLLED_BACK:
      return LedgerEventType.RULE_ROLLED_BACK;
    case DomainEventTypes.COACHING_CHECK_COMPLETED:
      return LedgerEventType.CHECK_RESULT;
    case DomainEventTypes.OVERSIGHT_FLAG_OVERRIDDEN:
      return LedgerEventType.OVERRIDE;
    case DomainEventTypes.OVERSIGHT_CASE_ESCALATED:
      return event.payload.level > 1
        ? LedgerEventType.SLA_ESCALATED
        : LedgerEventType.ESCALATION_CREATED;
    case DomainEventTypes.OVERSIGHT_VERDICT_RECORDED:
      return LedgerEventType.VERDICT;
    case DomainEventTypes.AUDIT_LEDGER_VERIFIED:
      return event.payload.intact
        ? LedgerEventType.LEDGER_VERIFIED
        : LedgerEventType.LEDGER_TAMPER_DETECTED;
  }
}
