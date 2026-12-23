import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CaseStatus,
  DomainEventTypes,
  FeedbackLabel,
  FlagStatus,
  Language,
  LedgerEventType,
  LlmProviderType,
  RoleName,
  Severity,
  SubmissionStatus,
  TenantStatus,
  VerdictDecision,
  mapDomainEventToLedgerEventType,
  type CoachingCheckResponse,
  type DomainEvent,
  type EscalationCaseDetailDto,
  type EscalationCaseDto,
  type VerdictDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  createAIGovernanceModule,
  type CostGovernorRepository,
  type LLMProvider,
  type TenantGovernanceConfig,
} from '../../src/modules/ai-governance/index.js';
import {
  createCoachingModule,
  type CoachingRepository,
  type OversightFlagRecord,
  type PolicyRetrievalPort,
  type RuleEvaluationPort,
  type SaveCoachingCheckInput,
} from '../../src/modules/coaching/index.js';
import { resolveSubmissionStatus } from '../../src/modules/coaching/submission-status.js';
import {
  createOversightAuditModule,
  type CreateEscalationCaseInput,
  type LedgerService,
  type ListEscalationCasesFilter,
  type OversightRepository,
  type OversightService,
  type RecordSignedVerdictInput,
} from '../../src/modules/oversight-audit/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { ConflictError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const OFFICER_ID = '33333333-3333-4333-8333-333333333333';
const CLAUSE_1_ID = '44444444-4444-4444-8444-444444444444';
const PASSWORD = 'ChangeMeOversight!123';

class InMemoryAuthRepository implements TenancyIdentityRepository {
  private readonly byEmail = new Map<string, AuthLookupUserRow>();
  private readonly byId = new Map<string, ActiveAuthUserRecord>();

  constructor(passwordHash: string) {
    const users = [
      {
        id: AGENT_ID,
        email: 'agent@demobank.local',
        fullName: 'Frontline Agent',
        role: RoleName.FRONTLINE_AGENT,
      },
      {
        id: OFFICER_ID,
        email: 'officer@demobank.local',
        fullName: 'Compliance Officer',
        role: RoleName.COMPLIANCE_OFFICER,
      },
    ];

    for (const u of users) {
      this.byEmail.set(u.email, {
        id: u.id,
        tenantId: TENANT_ID,
        tenantSlug: 'demo-bank',
        tenantStatus: TenantStatus.ACTIVE,
        roleName: u.role,
        email: u.email,
        passwordHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 0,
      });
      this.byId.set(u.id, {
        id: u.id,
        tenantId: TENANT_ID,
        tenantSlug: 'demo-bank',
        tenantStatus: TenantStatus.ACTIVE,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        teamId: null,
        language: Language.EN,
        isActive: true,
        tokenVersion: 0,
      });
    }
  }

  public async lookupUserByEmail(email: string) {
    return this.byEmail.get(email.toLowerCase()) ?? null;
  }
  public async getActiveUserById(_tid: string, uid: string) {
    return this.byId.get(uid) ?? null;
  }
  public async recordFailedLoginAttempt() {}
  public async resetLoginFailures() {}
  public async listTenants() {
    return [];
  }
  public async getTenantById() {
    return null;
  }
  public async createTenantWithAdmin(): Promise<never> {
    throw new Error('Not used');
  }
  public async updateTenantStatus() {
    return null;
  }
  public async listUsersByTenant() {
    return [];
  }
}

class InMemoryCoachingOversightRepo implements CoachingRepository {
  public readonly submissions = new Map<string, { status: SubmissionStatus; userId: string }>();
  public readonly checks = new Map<string, CoachingCheckResponse>();
  public readonly flags = new Map<string, OversightFlagRecord>();

  public async seedFlag(input: {
    id: string;
    submissionId: string;
    severity: Severity;
    nonOverridable?: boolean;
    reason?: string;
  }): Promise<void> {
    this.submissions.set(input.submissionId, {
      status: SubmissionStatus.FLAGGED,
      userId: AGENT_ID,
    });
    this.flags.set(input.id, {
      flagId: input.id,
      tenantId: TENANT_ID,
      coachingCheckId: crypto.randomUUID(),
      submissionId: input.submissionId,
      submissionOwnerId: AGENT_ID,
      severity: input.severity,
      status: FlagStatus.OPEN,
      reason: input.reason ?? 'Policy violation',
      nonOverridable: input.nonOverridable ?? false,
      overrideJustification: null,
    });
  }

  public async findByIdempotencyKey() {
    return null;
  }

  public async getCheckById(_tid: string, checkId: string) {
    return this.checks.get(checkId) ?? null;
  }

  public async saveCheckResult(input: SaveCoachingCheckInput): Promise<CoachingCheckResponse> {
    const submissionId = crypto.randomUUID();
    const checkId = crypto.randomUUID();
    this.submissions.set(submissionId, {
      status: input.submissionStatus,
      userId: input.userId,
    });

    const flagDtos = input.flags.map((f) => {
      const id = crypto.randomUUID();
      this.flags.set(id, {
        flagId: id,
        tenantId: input.tenantId,
        coachingCheckId: checkId,
        submissionId,
        submissionOwnerId: input.userId,
        severity: f.severity,
        status: f.status,
        reason: f.reason,
        nonOverridable: f.nonOverridable,
        overrideJustification: null,
      });
      return {
        id,
        ruleId: f.ruleId,
        fieldName: f.fieldName,
        severity: f.severity,
        status: f.status,
        reason: f.reason,
        nonOverridable: f.nonOverridable,
        confidence: f.confidence,
        citations: f.citations,
      };
    });

    const response: CoachingCheckResponse = {
      submissionId,
      checkId,
      submissionStatus: input.submissionStatus,
      checkStatus: input.checkStatus,
      tierUsed: input.tierUsed,
      confidence: input.confidence,
      abstained: input.abstained,
      advisoryNotice: input.advisoryNotice,
      flags: flagDtos,
      suggestions: input.suggestions,
      createdAt: new Date().toISOString(),
    };
    this.checks.set(checkId, response);
    return response;
  }

  public async getFlagForOversight(tenantId: string, flagId: string) {
    const flag = this.flags.get(flagId);
    return flag && flag.tenantId === tenantId ? { ...flag } : null;
  }

  public async getFlagDetailsForOversight(tenantId: string, flagIds: string[]) {
    const details = new Map<string, EscalationCaseDetailDto>();
    for (const id of flagIds) {
      const flag = this.flags.get(id);
      if (flag && flag.tenantId === tenantId) {
        details.set(id, {
          fieldName: 'amount',
          flagStatus: flag.status,
          reason: flag.reason,
          nonOverridable: flag.nonOverridable,
          confidence: 0.9,
          overrideJustification: flag.overrideJustification,
          overriddenByName: 'Frontline Agent',
          taskType: 'wire_transfer',
          submissionFields: { amount: 900000 },
          citations: [],
        });
      }
    }
    return details;
  }

  public async updateFlagOverrideOutcome(
    _tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
      justification: string;
      actorUserId: string;
      overriddenAt: Date;
    },
  ) {
    const flag = this.flags.get(input.flagId);
    if (flag) {
      flag.status = input.flagStatus;
      flag.overrideJustification = input.justification;
    }
    this.updateSubmissionStatus(input);
  }

  private updateSubmissionStatus(input: {
    submissionId: string;
    submissionStatus: SubmissionStatus;
  }): void {
    const sub = this.submissions.get(input.submissionId);
    if (sub) {
      const flags = [...this.flags.values()].filter((f) => f.submissionId === input.submissionId);
      sub.status = resolveSubmissionStatus(
        input.submissionStatus,
        flags.map((f) => f.status),
      );
    }
  }

  public async applyVerdictOutcome(
    _tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
    },
  ) {
    const flag = this.flags.get(input.flagId);
    if (flag) {
      flag.status = input.flagStatus;
    }
    this.updateSubmissionStatus(input);
  }
}

class InMemoryOversightRepo implements OversightRepository {
  public readonly cases = new Map<string, EscalationCaseDto>();

  public async createEscalationCase(input: CreateEscalationCaseInput): Promise<EscalationCaseDto> {
    const dup = Array.from(this.cases.values()).some(
      (c) => c.flagId === input.flagId && c.status !== CaseStatus.RESOLVED,
    );
    if (dup) {
      throw new ConflictError('Duplicate escalation case for flag');
    }
    const now = new Date().toISOString();
    const record: EscalationCaseDto = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      flagId: input.flagId,
      submissionId: input.submissionId,
      severity: input.severity,
      status: CaseStatus.OPEN,
      level: input.level,
      assigneeId: input.assigneeId,
      slaDueAt: input.slaDueAt.toISOString(),
      verdict: null,
      createdAt: now,
      updatedAt: now,
    };
    this.cases.set(record.id, record);
    return record;
  }

  public async listEscalationCases(
    tenantId: string,
    filters: ListEscalationCasesFilter = {},
  ): Promise<EscalationCaseDto[]> {
    return Array.from(this.cases.values())
      .filter((c) => c.tenantId === tenantId)
      .filter((c) => !filters.status || c.status === filters.status)
      .filter((c) => !filters.severity || c.severity === filters.severity)
      .filter((c) => !filters.assigneeId || c.assigneeId === filters.assigneeId)
      .sort((a, b) => Date.parse(a.slaDueAt) - Date.parse(b.slaDueAt));
  }

  public async getEscalationCaseById(
    tenantId: string,
    caseId: string,
  ): Promise<EscalationCaseDto | null> {
    const c = this.cases.get(caseId);
    return c && c.tenantId === tenantId ? c : null;
  }

  public async recordSignedVerdict(
    input: RecordSignedVerdictInput,
  ): Promise<{ updatedCase: EscalationCaseDto; verdict: VerdictDto } | null> {
    const existing = this.cases.get(input.caseId);
    if (!existing || existing.tenantId !== input.tenantId) {
      return null;
    }
    if (existing.verdict !== null || existing.status === CaseStatus.RESOLVED) {
      throw new ConflictError('Escalation case already has a signed reviewer verdict');
    }
    const verdict: VerdictDto = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      caseId: input.caseId,
      reviewerId: input.reviewerId,
      decision: input.decision,
      reason: input.reason,
      feedbackLabel: input.feedbackLabel,
      signedAt: input.signedAt.toISOString(),
    };
    existing.verdict = verdict;
    existing.status = CaseStatus.RESOLVED;
    existing.updatedAt = new Date().toISOString();
    return { updatedCase: { ...existing }, verdict };
  }
}

describe('oversight override, SLA escalation queue, abstention routing & reviewer signed verdict', () => {
  const passwordHash = bcrypt.hashSync(PASSWORD, 4);
  const fixedNow = new Date('2026-12-07T10:00:00.000Z');
  let eventBus: DomainEventBus;
  let emittedEvents: DomainEvent[];
  let coachingRepo: InMemoryCoachingOversightRepo;
  let oversightRepo: InMemoryOversightRepo;
  let oversightService: OversightService;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    eventBus = new DomainEventBus();
    emittedEvents = [];
    eventBus.subscribeAll((ev) => {
      emittedEvents.push(ev);
    });

    coachingRepo = new InMemoryCoachingOversightRepo();
    oversightRepo = new InMemoryOversightRepo();

    const govRepo: CostGovernorRepository = {
      getTenantBudgetAndSpend: async () => ({
        limits: { budgetDailyUsd: 10, budgetMonthlyUsd: 100 },
        spend: { dailySpentUsd: 0, monthlySpentUsd: 0 },
      }),
      getTenantGovernanceConfig: async (): Promise<TenantGovernanceConfig> => ({
        budgetDailyUsd: 10,
        budgetMonthlyUsd: 100,
        confidenceThreshold: 0.9,
        dataSovereign: true,
        providerOrder: [LlmProviderType.OLLAMA],
      }),
      insertUsageLog: async (input) => ({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        ...input,
      }),
    };

    const fakeOllama: LLMProvider = {
      providerType: LlmProviderType.OLLAMA,
      modelName: 'llama3.1:8b',
      isAvailable: () => true,
      complete: async () => ({
        provider: LlmProviderType.OLLAMA,
        modelName: 'llama3.1:8b',
        content: JSON.stringify({
          summary: 'Uncertain draft requiring review.',
          compliantClaim: false,
          suggestions: ['Escalated for compliance review.'],
          citedClauseIds: [CLAUSE_1_ID],
          flags: [],
        }),
        promptTokens: 50,
        completionTokens: 20,
        costUsd: 0,
        latencyMs: 10,
      }),
    };

    const aiGovernance = createAIGovernanceModule({
      costGovernorRepository: govRepo,
      aiServiceBaseUrl: 'http://ai.internal:8000',
      ollamaProvider: fakeOllama,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            model: 'intfloat/multilingual-e5-small',
            dimension: 384,
            count: 1,
            embeddings: [Array.from({ length: 384 }, () => 0.01)],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as unknown as typeof fetch,
      eventBus,
    });

    const ruleEngine: RuleEvaluationPort = {
      getActiveEvaluatableRules: async () => [],
      evaluateTaskSubmission: async () => ({
        evaluatedCount: 0,
        triggeredFlags: [],
        passedRuleIds: [],
        hasBlockingFlag: false,
      }),
    };

    const policyRetrieval: PolicyRetrievalPort = {
      getClausesWithDocumentsByIds: async () => [],
      searchHybridClauseCandidates: async () => [],
    };

    const tenancyIdentity = createTenancyIdentityModule({
      repository: new InMemoryAuthRepository(passwordHash),
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'oversight-test-secret-must-be-at-least-32-chars',
      cookieSecure: false,
    });

    const coaching = createCoachingModule({
      repository: coachingRepo,
      ruleEngine,
      policyRetrieval,
      aiGovernance: aiGovernance.facade,
      eventBus,
      auth: tenancyIdentity,
    });

    const oversightAudit = createOversightAuditModule({
      ledgerService: { append: vi.fn(), verify: vi.fn() } as unknown as LedgerService,
      eventBus,
      auth: tenancyIdentity,
      coachingOversight: coaching.service,
      oversightRepository: oversightRepo,
      registerSubscriber: false,
      now: () => fixedNow,
    });
    oversightService = oversightAudit.oversightService!;

    coaching.service.setAbstentionEscalationHandler(async (payload) => {
      await oversightService.createEscalationFromAbstention(payload);
    });

    app = createApp({
      eventBus,
      tenancyIdentity,
      coaching,
      oversightAudit,
    });
  });

  async function loginAs(email: string): Promise<string[]> {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as unknown as string[];
  }

  it('requires written justification, blocks non-overridable rules, and records LOW/MEDIUM overrides in the ledger', async () => {
    const agentCookies = await loginAs('agent@demobank.local');
    const medFlagId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const medSubId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const hardFlagId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const hardSubId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

    await coachingRepo.seedFlag({
      id: medFlagId,
      submissionId: medSubId,
      severity: Severity.MEDIUM,
    });
    await coachingRepo.seedFlag({
      id: hardFlagId,
      submissionId: hardSubId,
      severity: Severity.HIGH,
      nonOverridable: true,
    });

    // Missing or too-short justification rejected
    const missingJust = await request(app)
      .post(`/api/v1/oversight/flags/${medFlagId}/override`)
      .set('Cookie', agentCookies)
      .send({ justification: 'too short' });
    expect(missingJust.status).toBe(400);

    // Non-overridable flag blocks agent override
    const blocked = await request(app)
      .post('/api/v1/oversight/overrides')
      .set('Cookie', agentCookies)
      .send({
        flagId: hardFlagId,
        justification: 'Customer promised to bring CNIC tomorrow.',
      });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('NON_OVERRIDABLE_FLAG');

    // MEDIUM severity override succeeds cleanly without escalation and appends OVERRIDE ledger event
    const ok = await request(app)
      .post(`/api/v1/oversight/flags/${medFlagId}/override`)
      .set('Cookie', agentCookies)
      .send({
        justification: 'Verified secondary utility bill per branch manager allowance.',
      });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      flagId: medFlagId,
      status: FlagStatus.OVERRIDDEN,
      escalated: false,
      escalationCaseId: null,
      slaDueAt: null,
    });
    expect(coachingRepo.submissions.get(medSubId)?.status).toBe(SubmissionStatus.OVERRIDDEN);

    const overrideEv = emittedEvents.find(
      (e) => e.type === DomainEventTypes.OVERSIGHT_FLAG_OVERRIDDEN,
    );
    expect(overrideEv).toBeDefined();
    expect(mapDomainEventToLedgerEventType(overrideEv!)).toBe(LedgerEventType.OVERRIDE);
  });

  it('routes HIGH/CRITICAL overrides and low-confidence abstentions into escalation queue with SLA due date', async () => {
    const agentCookies = await loginAs('agent@demobank.local');
    const officerCookies = await loginAs('officer@demobank.local');

    const critFlagId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const critSubId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await coachingRepo.seedFlag({
      id: critFlagId,
      submissionId: critSubId,
      severity: Severity.CRITICAL,
    });

    // 1. CRITICAL override creates EscalationCase with 4-hour SLA
    const overrideRes = await request(app)
      .post(`/api/v1/oversight/flags/${critFlagId}/override`)
      .set('Cookie', agentCookies)
      .send({
        justification: 'Emergency VIP wire transfer verified offline by phone callback.',
      });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.escalated).toBe(true);
    expect(overrideRes.body.status).toBe(FlagStatus.ESCALATED);
    expect(overrideRes.body.slaDueAt).toBe('2026-12-07T14:00:00.000Z');
    expect(coachingRepo.submissions.get(critSubId)?.status).toBe(SubmissionStatus.ESCALATED);

    // 2. Low-confidence coaching check abstention automatically creates an escalation case
    const checkRes = await request(app)
      .post('/api/v1/checks')
      .set('Cookie', agentCookies)
      .send({
        taskType: 'wire_transfer',
        language: Language.EN,
        fields: {
          notes: 'Complex multi-party wire transfer with unclear beneficiary relationship.',
        },
      });
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.abstained).toBe(true);
    expect(checkRes.body.submissionStatus).toBe(SubmissionStatus.ESCALATED);

    // Both cases appear in reviewer queue ordered by SLA due date
    const queueRes = await request(app)
      .get('/api/v1/oversight/cases')
      .set('Cookie', officerCookies);
    expect(queueRes.status).toBe(200);
    const cases = queueRes.body.cases as EscalationCaseDto[];
    expect(cases).toHaveLength(2);
    expect(cases[0]?.severity).toBe(Severity.CRITICAL);
    expect(cases[1]?.severity).toBe(Severity.HIGH);

    // Reviewer context (FR-7.5) is attached to the list and to a single case
    expect(cases[0]?.detail).toMatchObject({
      flagStatus: FlagStatus.ESCALATED,
      overrideJustification: 'Emergency VIP wire transfer verified offline by phone callback.',
      taskType: 'wire_transfer',
      submissionFields: { amount: 900000 },
    });
    const caseRes = await request(app)
      .get(`/api/v1/oversight/cases/${cases[0]!.id}`)
      .set('Cookie', officerCookies);
    expect(caseRes.status).toBe(200);
    expect(caseRes.body.escalationCase.detail).toEqual(cases[0]?.detail);

    const escalationEvents = emittedEvents.filter(
      (e) => e.type === DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
    );
    expect(escalationEvents).toHaveLength(2);
    expect(mapDomainEventToLedgerEventType(escalationEvents[0]!)).toBe(
      LedgerEventType.ESCALATION_CREATED,
    );
  });

  it('enforces reviewer-only signed verdicts (APPROVE, REJECT, RETURN) and records ledger verdicts', async () => {
    const agentCookies = await loginAs('agent@demobank.local');
    const officerCookies = await loginAs('officer@demobank.local');

    const flagA = '12121212-1212-4121-8121-121212121212';
    const subA = '13131313-1313-4131-8131-131313131313';
    const flagB = '14141414-1414-4141-8141-141414141414';
    const subB = '15151515-1515-4151-8151-151515151515';
    const flagC = '16161616-1616-4161-8161-161616161616';
    const subC = '17171717-1717-4171-8171-171717171717';

    for (const [f, s] of [
      [flagA, subA],
      [flagB, subB],
      [flagC, subC],
    ] as const) {
      await coachingRepo.seedFlag({ id: f, submissionId: s, severity: Severity.HIGH });
      await request(app)
        .post(`/api/v1/oversight/flags/${f}/override`)
        .set('Cookie', agentCookies)
        .send({ justification: 'Escalating high severity compliance flag for officer verdict.' });
    }

    const queueRes = await request(app)
      .get('/api/v1/oversight/cases')
      .set('Cookie', officerCookies);
    const cases = queueRes.body.cases as EscalationCaseDto[];
    expect(cases).toHaveLength(3);

    const caseA = cases.find((c) => c.flagId === flagA)!;
    const caseB = cases.find((c) => c.flagId === flagB)!;
    const caseC = cases.find((c) => c.flagId === flagC)!;

    // Frontline agent CANNOT sign verdicts
    const agentAttempt = await request(app)
      .post(`/api/v1/oversight/cases/${caseA.id}/verdict`)
      .set('Cookie', agentCookies)
      .send({ decision: VerdictDecision.APPROVE, reason: 'Self-approving my override' });
    expect(agentAttempt.status).toBe(403);

    // 1. APPROVE
    const approveRes = await request(app)
      .post(`/api/v1/oversight/cases/${caseA.id}/verdict`)
      .set('Cookie', officerCookies)
      .send({
        decision: VerdictDecision.APPROVE,
        reason: 'Supporting source documents verified cleanly.',
        feedbackLabel: FeedbackLabel.AI_WRONG,
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.escalationCase.status).toBe(CaseStatus.RESOLVED);
    expect(approveRes.body.signatureDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(coachingRepo.flags.get(flagA)?.status).toBe(FlagStatus.OVERRIDDEN);
    expect(coachingRepo.submissions.get(subA)?.status).toBe(SubmissionStatus.APPROVED);

    // Duplicate verdict is blocked
    const dupVerdict = await request(app)
      .post(`/api/v1/oversight/cases/${caseA.id}/verdict`)
      .set('Cookie', officerCookies)
      .send({ decision: VerdictDecision.REJECT, reason: 'Trying to overwrite decision' });
    expect(dupVerdict.status).toBe(409);

    // 2. REJECT
    const rejectRes = await request(app)
      .post(`/api/v1/oversight/cases/${caseB.id}/verdict`)
      .set('Cookie', officerCookies)
      .send({
        decision: VerdictDecision.REJECT,
        reason: 'Override justification insufficient under AML policy.',
        feedbackLabel: FeedbackLabel.AI_CORRECT,
      });
    expect(rejectRes.status).toBe(200);
    expect(coachingRepo.flags.get(flagB)?.status).toBe(FlagStatus.OVERRIDDEN_AND_REJECTED);
    expect(coachingRepo.submissions.get(subB)?.status).toBe(SubmissionStatus.REJECTED);

    // 3. RETURN
    const returnRes = await request(app)
      .post(`/api/v1/oversight/cases/${caseC.id}/verdict`)
      .set('Cookie', officerCookies)
      .send({
        decision: VerdictDecision.RETURN,
        reason: 'Agent must attach stamped bank statement and resubmit.',
      });
    expect(returnRes.status).toBe(200);
    expect(coachingRepo.flags.get(flagC)?.status).toBe(FlagStatus.OPEN);
    expect(coachingRepo.submissions.get(subC)?.status).toBe(SubmissionStatus.DRAFT);

    const verdictEvents = emittedEvents.filter(
      (e) => e.type === DomainEventTypes.OVERSIGHT_VERDICT_RECORDED,
    );
    expect(verdictEvents).toHaveLength(3);
    expect(mapDomainEventToLedgerEventType(verdictEvents[0]!)).toBe(LedgerEventType.VERDICT);
  });

  const override = (flagId: string) =>
    oversightService.overrideFlag(TENANT_ID, AGENT_ID, {
      flagId,
      justification: 'Branch manager approval is on file.',
    });
  const sign = (caseId: string, decision: VerdictDecision) =>
    oversightService.submitVerdict(TENANT_ID, OFFICER_ID, caseId, { decision, reason: 'Reviewed' });

  async function seedFlags(...severities: Severity[]) {
    const submissionId = crypto.randomUUID();
    const flagIds = severities.map(() => crypto.randomUUID());
    for (const [i, severity] of severities.entries()) {
      await coachingRepo.seedFlag({ id: flagIds[i]!, submissionId, severity });
    }
    return { flagIds, status: () => coachingRepo.submissions.get(submissionId)?.status };
  }

  it('keeps the submission on hold until every escalated flag has a verdict', async () => {
    const { flagIds, status } = await seedFlags(Severity.HIGH, Severity.MEDIUM, Severity.CRITICAL);
    const [high, medium, critical] = flagIds as [string, string, string];

    const first = await override(high);
    await override(medium);
    expect(status()).toBe(SubmissionStatus.ESCALATED);

    const second = await override(critical);
    await sign(first.escalationCaseId!, VerdictDecision.APPROVE);
    expect(status()).toBe(SubmissionStatus.ESCALATED);
    await sign(second.escalationCaseId!, VerdictDecision.APPROVE);
    expect(status()).toBe(SubmissionStatus.APPROVED);
  });

  it('opens a new case when a returned flag is overridden again', async () => {
    const { flagIds, status } = await seedFlags(Severity.HIGH);
    const first = await override(flagIds[0]!);
    await sign(first.escalationCaseId!, VerdictDecision.RETURN);

    const second = await override(flagIds[0]!);
    expect(second.escalationCaseId).not.toBe(first.escalationCaseId);
    expect(status()).toBe(SubmissionStatus.ESCALATED);
    expect(oversightRepo.cases.get(first.escalationCaseId!)?.verdict?.decision).toBe(
      VerdictDecision.RETURN,
    );
  });

  it('leaves the flag and submission unchanged when the case cannot be created', async () => {
    const { flagIds, status } = await seedFlags(Severity.HIGH);
    vi.spyOn(oversightRepo, 'createEscalationCase').mockRejectedValueOnce(
      new ConflictError('Duplicate escalation case for flag'),
    );
    await expect(override(flagIds[0]!)).rejects.toThrow(ConflictError);
    expect(coachingRepo.flags.get(flagIds[0]!)?.status).toBe(FlagStatus.OPEN);
    expect(status()).toBe(SubmissionStatus.FLAGGED);
  });
});
