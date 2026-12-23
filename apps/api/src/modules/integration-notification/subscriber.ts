import {
  DomainEventTypes,
  RoleName,
  Severity,
  VerdictDecision,
  type DomainEventBusPort,
} from '@synaprule/shared';
import type { NotificationService } from './service.js';

/** Resolves notification recipients by role (implemented by `tenancy-identity`). */
export interface UserDirectoryPort {
  listActiveUserIdsByRole(tenantId: string, roles: RoleName[]): Promise<string[]>;
}

/** Resolves the agent who owns a submission (implemented by `coaching`). */
export interface SubmissionOwnerPort {
  getSubmissionOwnerId(tenantId: string, submissionId: string): Promise<string | null>;
}

export interface NotificationSubscriberDeps {
  eventBus: DomainEventBusPort;
  service: NotificationService;
  userDirectory: UserDirectoryPort;
  submissionOwners: SubmissionOwnerPort;
}

const VERDICT_MESSAGES: Record<VerdictDecision, { severity: Severity; title: string; body: string }> =
  {
    [VerdictDecision.APPROVE]: {
      severity: Severity.INFO,
      title: 'Override approved',
      body: 'A compliance reviewer approved your submission.',
    },
    [VerdictDecision.REJECT]: {
      severity: Severity.HIGH,
      title: 'Submission rejected',
      body: 'A compliance reviewer upheld the flag and rejected your submission.',
    },
    [VerdictDecision.RETURN]: {
      severity: Severity.MEDIUM,
      title: 'Submission returned',
      body: 'A compliance reviewer sent your submission back for changes.',
    },
  };

function caseRef(caseId: string): string {
  return `#${caseId.slice(0, 8).toUpperCase()}`;
}

/**
 * Creates in-app notifications from domain events (`FR-C.6`, `UC-11` step 5, `UC-14` step 7).
 * Messages carry ids and counts only, never submission content, so no PII is copied here.
 */
export function registerNotificationSubscriber(deps: NotificationSubscriberDeps): () => void {
  const { eventBus, service, userDirectory, submissionOwners } = deps;

  const unsubscribers = [
    eventBus.subscribe(DomainEventTypes.OVERSIGHT_CASE_ESCALATED, async (event) => {
      const { caseId, severity, level, assigneeId } = event.payload;
      let userIds = assigneeId
        ? [assigneeId]
        : await userDirectory.listActiveUserIdsByRole(event.tenantId, [
            RoleName.COMPLIANCE_OFFICER,
          ]);
      if (userIds.length === 0) {
        // Tenant admins can also sign verdicts, so a case is never left without a recipient.
        userIds = await userDirectory.listActiveUserIdsByRole(event.tenantId, [
          RoleName.TENANT_ADMIN,
        ]);
      }
      await service.notify({
        tenantId: event.tenantId,
        userIds,
        severity,
        title: 'Case needs review',
        body: `Escalation case ${caseRef(caseId)} (${severity.toLowerCase()}, level ${level}) is waiting in the reviewer queue.`,
      });
    }),

    eventBus.subscribe(DomainEventTypes.OVERSIGHT_VERDICT_RECORDED, async (event) => {
      const { submissionId, caseId, decision } = event.payload;
      const ownerId = await submissionOwners.getSubmissionOwnerId(event.tenantId, submissionId);
      const message = VERDICT_MESSAGES[decision];
      await service.notify({
        tenantId: event.tenantId,
        userIds: ownerId ? [ownerId] : [],
        severity: message.severity,
        title: message.title,
        body: `${message.body} Case ${caseRef(caseId)}.`,
      });
    }),

    eventBus.subscribe(DomainEventTypes.POLICY_DOCUMENT_INDEXED, async (event) => {
      const { clauseCount } = event.payload;
      await service.notify({
        tenantId: event.tenantId,
        userIds: await policyRecipients(event.tenantId, event.actorUserId),
        severity: Severity.INFO,
        title: 'Policy document ready',
        body: `Processing finished: ${clauseCount} ${clauseCount === 1 ? 'clause is' : 'clauses are'} now searchable.`,
      });
    }),

    eventBus.subscribe(DomainEventTypes.POLICY_DOCUMENT_FAILED, async (event) => {
      await service.notify({
        tenantId: event.tenantId,
        userIds: await policyRecipients(event.tenantId, event.actorUserId),
        severity: Severity.HIGH,
        title:
          event.payload.status === 'QUARANTINED'
            ? 'Policy document quarantined'
            : 'Policy document failed',
        body: 'A policy document could not be processed. Open Policies to see the error.',
      });
    }),
  ];

  /** The acting user, or everyone who manages policies: background ingestion has no actor. */
  async function policyRecipients(tenantId: string, actorUserId: string | null): Promise<string[]> {
    return actorUserId
      ? [actorUserId]
      : userDirectory.listActiveUserIdsByRole(tenantId, [
          RoleName.TENANT_ADMIN,
          RoleName.COMPLIANCE_OFFICER,
        ]);
  }

  return () => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
  };
}
