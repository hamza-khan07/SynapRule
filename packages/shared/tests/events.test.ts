import { describe, expect, it } from 'vitest';
import {
  CheckStatus,
  DocumentStatus,
  DomainEventTypes,
  LedgerEventType,
  ModelTier,
  RoleName,
  Severity,
  TenantStatus,
  VerdictDecision,
  createDomainEvent,
  mapDomainEventToLedgerEventType,
} from '../src/index.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

describe('typed domain events', () => {
  it('creates an identified, timestamped domain event envelope', () => {
    const event = createDomainEvent({
      type: DomainEventTypes.COACHING_CHECK_COMPLETED,
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      correlationId: 'req-abc-123',
      payload: {
        submissionId: '33333333-3333-4333-8333-333333333333',
        checkId: '44444444-4444-4444-8444-444444444444',
        checkStatus: CheckStatus.FLAGGED,
        tierUsed: ModelTier.RULES,
        confidence: 1,
        abstained: false,
        flagCount: 1,
      },
    });

    expect(event.eventId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(Date.parse(event.occurredAt)).not.toBeNaN();
    expect(event.correlationId).toBe('req-abc-123');
    expect(mapDomainEventToLedgerEventType(event)).toBe(LedgerEventType.CHECK_RESULT);
  });

  it('supports nullable actorUserId for system events and maps variants to LedgerEventType', () => {
    const slaEscalated = createDomainEvent({
      type: DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
      tenantId: TENANT_ID,
      actorUserId: null,
      payload: {
        caseId: '33333333-3333-4333-8333-333333333333',
        flagId: '44444444-4444-4444-8444-444444444444',
        severity: Severity.CRITICAL,
        level: 2,
        assigneeId: USER_ID,
        slaDueAt: '2026-12-06T22:00:00.000Z',
      },
    });
    expect(slaEscalated.actorUserId).toBeNull();
    expect(mapDomainEventToLedgerEventType(slaEscalated)).toBe(LedgerEventType.SLA_ESCALATED);

    const suspended = createDomainEvent({
      type: DomainEventTypes.TENANT_STATUS_CHANGED,
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      payload: {
        targetTenantId: TENANT_ID,
        previousStatus: TenantStatus.ACTIVE,
        newStatus: TenantStatus.SUSPENDED,
      },
    });
    expect(mapDomainEventToLedgerEventType(suspended)).toBe(LedgerEventType.TENANT_SUSPENDED);

    const quarantined = createDomainEvent({
      type: DomainEventTypes.POLICY_DOCUMENT_FAILED,
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      payload: {
        documentId: '33333333-3333-4333-8333-333333333333',
        documentVersionId: '44444444-4444-4444-8444-444444444444',
        status: DocumentStatus.QUARANTINED,
        reason: 'Prompt injection detected',
      },
    });
    expect(mapDomainEventToLedgerEventType(quarantined)).toBe(LedgerEventType.POLICY_QUARANTINED);

    const verdict = createDomainEvent({
      type: DomainEventTypes.OVERSIGHT_VERDICT_RECORDED,
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      payload: {
        caseId: '33333333-3333-4333-8333-333333333333',
        verdictId: '44444444-4444-4444-8444-444444444444',
        submissionId: '55555555-5555-4555-8555-555555555555',
        decision: VerdictDecision.REJECT,
        feedbackLabel: null,
      },
    });
    expect(mapDomainEventToLedgerEventType(verdict)).toBe(LedgerEventType.VERDICT);

    const login = createDomainEvent({
      type: DomainEventTypes.AUTH_LOGIN_SUCCEEDED,
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      payload: { userId: USER_ID, role: RoleName.FRONTLINE_AGENT },
    });
    expect(mapDomainEventToLedgerEventType(login)).toBe(LedgerEventType.LOGIN_SUCCESS);
  });
});
