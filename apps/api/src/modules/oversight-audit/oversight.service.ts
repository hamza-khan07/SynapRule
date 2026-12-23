import {
  DomainEventTypes,
  FlagStatus,
  Severity,
  SubmissionStatus,
  VerdictDecision,
  createDomainEvent,
  type DomainEventBusPort,
  type EscalationCaseDto,
  type OverrideFlagRequest,
  type OverrideFlagResponse,
  type SubmitVerdictRequest,
  type VerdictDto,
} from '@synaprule/shared';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import type { CoachingOversightPort } from '../coaching/index.js';
import { canonicalJson, sha256Hex } from './merkle.js';
import type { ListEscalationCasesFilter, OversightRepository } from './repository.js';

export const DEFAULT_SLA_HOURS_BY_SEVERITY: Readonly<Record<Severity, number>> = {
  [Severity.CRITICAL]: 4,
  [Severity.HIGH]: 24,
  [Severity.MEDIUM]: 48,
  [Severity.LOW]: 72,
  [Severity.INFO]: 72,
};

export interface SignedVerdictResponse {
  escalationCase: EscalationCaseDto;
  verdict: VerdictDto;
  signatureDigest: string;
}

export interface OversightServiceDeps {
  repository: OversightRepository;
  coachingOversight: CoachingOversightPort;
  eventBus: DomainEventBusPort;
  slaHoursBySeverity?: Partial<Record<Severity, number>>;
  now?: () => Date;
}

/**
 * Human Oversight Workflow Service (`FR-7.4`, `FR-7.5`, `FR-7.7`, `UC-11`, `UC-14`):
 * - Flag override requiring written justification (blocks `nonOverridable` rules per SRDS Table 5.6).
 * - Routes HIGH/CRITICAL overrides and low-confidence abstentions into the reviewer escalation queue with SLA timer.
 * - Records human reviewer signed verdicts (`APPROVE`, `REJECT`, `RETURN`); AI never decides (`SF-01`).
 * - Emits domain events recorded in the tamper-evident audit ledger.
 */
export class OversightService {
  private readonly slaHours: Readonly<Record<Severity, number>>;
  private readonly now: () => Date;

  constructor(private readonly deps: OversightServiceDeps) {
    this.slaHours = {
      ...DEFAULT_SLA_HOURS_BY_SEVERITY,
      ...deps.slaHoursBySeverity,
    };
    this.now = deps.now ?? (() => new Date());
  }

  public computeSlaDueAt(severity: Severity, baseDate: Date = this.now()): Date {
    const hours = this.slaHours[severity] ?? 24;
    return new Date(baseDate.getTime() + hours * 60 * 60 * 1000);
  }

  public async overrideFlag(
    tenantId: string,
    actorUserId: string,
    input: OverrideFlagRequest,
  ): Promise<OverrideFlagResponse> {
    const flag = await this.deps.coachingOversight.getFlagForOversight(tenantId, input.flagId);
    if (!flag) {
      throw new NotFoundError('Compliance flag not found');
    }

    if (flag.status !== FlagStatus.OPEN) {
      throw new ConflictError(`Compliance flag cannot be overridden from status ${flag.status}`);
    }

    // SRDS Table 5.6 R4/R5: deterministic non-overridable rules block agent overrides until fixed.
    if (flag.nonOverridable) {
      throw new BadRequestError(
        'Non-overridable compliance flags cannot be bypassed; update the submission to satisfy the rule.',
        { flagId: flag.flagId },
        'NON_OVERRIDABLE_FLAG',
      );
    }

    const now = this.now();
    const isHighOrCritical = flag.severity === Severity.HIGH || flag.severity === Severity.CRITICAL;

    if (!isHighOrCritical) {
      await this.deps.coachingOversight.updateFlagOverrideOutcome(tenantId, {
        flagId: flag.flagId,
        submissionId: flag.submissionId,
        flagStatus: FlagStatus.OVERRIDDEN,
        submissionStatus: SubmissionStatus.OVERRIDDEN,
        justification: input.justification,
        actorUserId,
        overriddenAt: now,
      });

      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.OVERSIGHT_FLAG_OVERRIDDEN,
          tenantId,
          actorUserId,
          payload: {
            flagId: flag.flagId,
            submissionId: flag.submissionId,
            severity: flag.severity,
            escalated: false,
            escalationCaseId: null,
          },
        }),
      );

      return {
        flagId: flag.flagId,
        status: FlagStatus.OVERRIDDEN,
        escalated: false,
        escalationCaseId: null,
        slaDueAt: null,
      };
    }

    const slaDueAt = this.computeSlaDueAt(flag.severity, now);
    // The case comes first: if it cannot be created, the flag and submission stay unchanged.
    const createdCase = await this.deps.repository.createEscalationCase({
      tenantId,
      flagId: flag.flagId,
      submissionId: flag.submissionId,
      severity: flag.severity,
      level: 1,
      assigneeId: null,
      slaDueAt,
    });

    await this.deps.coachingOversight.updateFlagOverrideOutcome(tenantId, {
      flagId: flag.flagId,
      submissionId: flag.submissionId,
      flagStatus: FlagStatus.ESCALATED,
      submissionStatus: SubmissionStatus.ESCALATED,
      justification: input.justification,
      actorUserId,
      overriddenAt: now,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_FLAG_OVERRIDDEN,
        tenantId,
        actorUserId,
        payload: {
          flagId: flag.flagId,
          submissionId: flag.submissionId,
          severity: flag.severity,
          escalated: true,
          escalationCaseId: createdCase.id,
        },
      }),
    );

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
        tenantId,
        actorUserId,
        payload: {
          caseId: createdCase.id,
          flagId: flag.flagId,
          severity: flag.severity,
          level: createdCase.level,
          assigneeId: createdCase.assigneeId,
          slaDueAt: createdCase.slaDueAt,
        },
      }),
    );

    return {
      flagId: flag.flagId,
      status: FlagStatus.ESCALATED,
      escalated: true,
      escalationCaseId: createdCase.id,
      slaDueAt: createdCase.slaDueAt,
    };
  }

  /**
   * Routes low-confidence coaching check abstentions (`Algorithm 1 line 22`, `FR-7.5`)
   * directly into the human reviewer escalation queue with an SLA due date.
   */
  public async createEscalationFromAbstention(input: {
    tenantId: string;
    submissionId: string;
    flagId: string;
    severity: Severity;
    actorUserId: string;
  }): Promise<EscalationCaseDto> {
    const slaDueAt = this.computeSlaDueAt(input.severity, this.now());
    const createdCase = await this.deps.repository.createEscalationCase({
      tenantId: input.tenantId,
      flagId: input.flagId,
      submissionId: input.submissionId,
      severity: input.severity,
      level: 1,
      assigneeId: null,
      slaDueAt,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        payload: {
          caseId: createdCase.id,
          flagId: input.flagId,
          severity: input.severity,
          level: createdCase.level,
          assigneeId: createdCase.assigneeId,
          slaDueAt: createdCase.slaDueAt,
        },
      }),
    );

    return createdCase;
  }

  public async listEscalationCases(
    tenantId: string,
    filters?: ListEscalationCasesFilter,
  ): Promise<EscalationCaseDto[]> {
    const cases = await this.deps.repository.listEscalationCases(tenantId, filters);
    return this.attachCaseDetails(tenantId, cases);
  }

  public async getEscalationCase(tenantId: string, caseId: string): Promise<EscalationCaseDto> {
    const found = await this.deps.repository.getEscalationCaseById(tenantId, caseId);
    if (!found) {
      throw new NotFoundError('Escalation case not found');
    }
    const [enriched] = await this.attachCaseDetails(tenantId, [found]);
    return enriched ?? found;
  }

  /** Adds flag reason, submitted fields, justification and citations for the reviewer (`FR-7.5`). */
  private async attachCaseDetails(
    tenantId: string,
    cases: EscalationCaseDto[],
  ): Promise<EscalationCaseDto[]> {
    if (cases.length === 0) {
      return cases;
    }
    const details = await this.deps.coachingOversight.getFlagDetailsForOversight(
      tenantId,
      cases.map((c) => c.flagId),
    );
    return cases.map((c) => {
      const detail = details.get(c.flagId);
      return detail ? { ...c, detail } : c;
    });
  }

  /**
   * Human reviewer signs verdict (`APPROVE`, `REJECT`, or `RETURN`) with reason (`FR-7.7`, `Table 5.5`).
   * Updates `Flag` & `Submission` states and records signed verdict in the tamper-evident audit ledger.
   */
  public async submitVerdict(
    tenantId: string,
    reviewerId: string,
    caseId: string,
    input: SubmitVerdictRequest,
  ): Promise<SignedVerdictResponse> {
    const signedAt = this.now();
    const recorded = await this.deps.repository.recordSignedVerdict({
      tenantId,
      caseId,
      reviewerId,
      decision: input.decision,
      reason: input.reason,
      feedbackLabel: input.feedbackLabel ?? null,
      signedAt,
    });
    if (!recorded) {
      throw new NotFoundError('Escalation case not found');
    }

    const { updatedCase, verdict } = recorded;
    const outcome = mapVerdictToOutcomes(input.decision);
    await this.deps.coachingOversight.applyVerdictOutcome(tenantId, {
      flagId: updatedCase.flagId,
      submissionId: updatedCase.submissionId,
      flagStatus: outcome.flagStatus,
      submissionStatus: outcome.submissionStatus,
    });

    const signatureDigest = sha256Hex(
      canonicalJson({
        tenantId,
        caseId: updatedCase.id,
        verdictId: verdict.id,
        reviewerId,
        decision: verdict.decision,
        reason: verdict.reason,
        feedbackLabel: verdict.feedbackLabel,
        signedAt: verdict.signedAt,
      }),
    );

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_VERDICT_RECORDED,
        tenantId,
        actorUserId: reviewerId,
        payload: {
          caseId: updatedCase.id,
          verdictId: verdict.id,
          submissionId: updatedCase.submissionId,
          decision: verdict.decision,
          feedbackLabel: verdict.feedbackLabel,
        },
      }),
    );

    return {
      escalationCase: updatedCase,
      verdict,
      signatureDigest,
    };
  }
}

function mapVerdictToOutcomes(decision: VerdictDecision): {
  flagStatus: FlagStatus;
  submissionStatus: SubmissionStatus;
} {
  switch (decision) {
    case VerdictDecision.APPROVE:
      return {
        flagStatus: FlagStatus.OVERRIDDEN,
        submissionStatus: SubmissionStatus.APPROVED,
      };
    case VerdictDecision.REJECT:
      return {
        flagStatus: FlagStatus.OVERRIDDEN_AND_REJECTED,
        submissionStatus: SubmissionStatus.REJECTED,
      };
    case VerdictDecision.RETURN:
      return {
        flagStatus: FlagStatus.OPEN,
        submissionStatus: SubmissionStatus.DRAFT,
      };
  }
}
