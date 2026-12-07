import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CheckStatus,
  DomainEventTypes,
  Language,
  LedgerEventType,
  LlmProviderType,
  ModelTier,
  RoleName,
  RuleStatus,
  Severity,
  TenantStatus,
  mapDomainEventToLedgerEventType,
  type ClauseDto,
  type DomainEvent,
  type EvaluatableRule,
  type JsonLogicRule,
  type RuleDto,
  type RuleVersionDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import type {
  AIGovernanceFacade,
  GovernedCompletionInput,
  GovernedCompletionResult,
} from '../../src/modules/ai-governance/index.js';
import {
  createRuleEngineModule,
  type ActivateRuleVersionResult,
  type CreateRuleRecordInput,
  type CreateRuleVersionRecordInput,
  type ListRulesFilter,
  type PolicyLookupPort,
  type RollbackRuleVersionResult,
  type RuleEngineRepository,
} from '../../src/modules/rule-engine/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { BadRequestError, NotFoundError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const PACK_ID = '22222222-2222-4222-8222-222222222222';
const DOC_VERSION_ID = '33333333-3333-4333-8333-333333333333';
const CLAUSE_1_ID = '44444444-4444-4444-8444-444444444444';
const CLAUSE_2_ID = '55555555-5555-4555-8555-555555555555';
const OFFICER_ID = '66666666-6666-4666-8666-666666666666';
const AGENT_ID = '77777777-7777-4777-8777-777777777777';
const PASSWORD = 'ChangeMeRule!123';

class InMemoryAuthRepository implements TenancyIdentityRepository {
  private readonly usersByEmail = new Map<string, AuthLookupUserRow>();
  private readonly usersById = new Map<string, ActiveAuthUserRecord>();

  constructor(passwordHash: string) {
    const users = [
      {
        id: OFFICER_ID,
        email: 'officer@demobank.local',
        fullName: 'Compliance Officer',
        role: RoleName.COMPLIANCE_OFFICER,
      },
      {
        id: AGENT_ID,
        email: 'agent@demobank.local',
        fullName: 'Frontline Agent',
        role: RoleName.FRONTLINE_AGENT,
      },
    ];

    for (const u of users) {
      this.usersByEmail.set(u.email, {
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

      this.usersById.set(u.id, {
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

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    return this.usersByEmail.get(email.toLowerCase()) ?? null;
  }

  public async getActiveUserById(
    _tenantId: string,
    userId: string,
  ): Promise<ActiveAuthUserRecord | null> {
    return this.usersById.get(userId) ?? null;
  }

  public async recordFailedLoginAttempt(): Promise<void> {}
  public async resetLoginFailures(): Promise<void> {}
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

class InMemoryPolicyLookup implements PolicyLookupPort {
  public readonly packs = new Set<string>([PACK_ID]);
  public readonly clauses: ClauseDto[] = [
    {
      id: CLAUSE_1_ID,
      tenantId: TENANT_ID,
      documentVersionId: DOC_VERSION_ID,
      sectionNo: '2.1',
      heading: 'Cash Deposit Threshold',
      body: 'Collect verified source of funds declaration for cash deposits exceeding PKR 2,000,000.',
      orderIndex: 1,
    },
    {
      id: CLAUSE_2_ID,
      tenantId: TENANT_ID,
      documentVersionId: DOC_VERSION_ID,
      sectionNo: '2.2',
      heading: 'CNIC Verification',
      body: 'Customer CNIC must match XXXXX-XXXXXXX-X format before opening an account.',
      orderIndex: 2,
    },
  ];

  public async assertPackExists(_tenantId: string, policyPackId: string): Promise<void> {
    if (!this.packs.has(policyPackId)) {
      throw new NotFoundError('Policy pack not found');
    }
  }

  public async listClausesByPack(
    _tenantId: string,
    policyPackId: string,
    clauseIds?: readonly string[],
  ): Promise<ClauseDto[]> {
    await this.assertPackExists(_tenantId, policyPackId);
    if (!clauseIds || clauseIds.length === 0) {
      return this.clauses;
    }
    const wanted = new Set(clauseIds);
    return this.clauses.filter((c) => wanted.has(c.id));
  }
}

interface StoredRule {
  id: string;
  tenantId: string;
  policyPackId: string;
  name: string;
  description: string | null;
  taskType: string;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
  versions: RuleVersionDto[];
}

class InMemoryRuleEngineRepository implements RuleEngineRepository {
  public readonly rules = new Map<string, StoredRule>();

  private toDto(stored: StoredRule): RuleDto {
    const sorted = [...stored.versions].sort((a, b) => b.versionNumber - a.versionNumber);
    const latestVersion = sorted[0]!;
    const activeVersion = stored.activeVersionId
      ? (sorted.find((v) => v.id === stored.activeVersionId) ?? null)
      : null;

    return {
      id: stored.id,
      tenantId: stored.tenantId,
      policyPackId: stored.policyPackId,
      name: stored.name,
      description: stored.description,
      taskType: stored.taskType,
      activeVersion,
      latestVersion,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    };
  }

  public async listRules(tenantId: string, filters: ListRulesFilter = {}): Promise<RuleDto[]> {
    return Array.from(this.rules.values())
      .filter((r) => r.tenantId === tenantId)
      .filter((r) => !filters.policyPackId || r.policyPackId === filters.policyPackId)
      .filter((r) => !filters.taskType || r.taskType === filters.taskType)
      .filter((r) => !filters.status || r.versions.some((v) => v.status === filters.status))
      .map((r) => this.toDto(r));
  }

  public async getRuleById(tenantId: string, ruleId: string): Promise<RuleDto | null> {
    const stored = this.rules.get(ruleId);
    return stored && stored.tenantId === tenantId ? this.toDto(stored) : null;
  }

  public async listRuleVersions(tenantId: string, ruleId: string): Promise<RuleVersionDto[]> {
    const stored = this.rules.get(ruleId);
    if (!stored || stored.tenantId !== tenantId) {
      throw new NotFoundError('Compliance rule not found');
    }
    return [...stored.versions].sort((a, b) => b.versionNumber - a.versionNumber);
  }

  public async createRule(input: CreateRuleRecordInput): Promise<RuleDto> {
    const now = new Date().toISOString();
    const ruleId = crypto.randomUUID();
    const version: RuleVersionDto = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      ruleId,
      versionNumber: 1,
      status: RuleStatus.DRAFT,
      severity: input.severity,
      nonOverridable: input.nonOverridable,
      message: input.message,
      logic: input.logic,
      citedClauseIds: [...new Set(input.citedClauseIds)],
      createdAt: now,
    };

    const stored: StoredRule = {
      id: ruleId,
      tenantId: input.tenantId,
      policyPackId: input.policyPackId,
      name: input.name,
      description: input.description,
      taskType: input.taskType,
      activeVersionId: null,
      createdAt: now,
      updatedAt: now,
      versions: [version],
    };

    this.rules.set(ruleId, stored);
    return this.toDto(stored);
  }

  public async createRuleVersion(input: CreateRuleVersionRecordInput): Promise<RuleDto | null> {
    const stored = this.rules.get(input.ruleId);
    if (!stored || stored.tenantId !== input.tenantId) {
      return null;
    }

    const now = new Date().toISOString();
    const nextNum = Math.max(...stored.versions.map((v) => v.versionNumber)) + 1;

    if (input.name !== undefined) stored.name = input.name;
    if (input.description !== undefined) stored.description = input.description;
    if (input.taskType !== undefined) stored.taskType = input.taskType;
    stored.updatedAt = now;

    stored.versions.push({
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      ruleId: stored.id,
      versionNumber: nextNum,
      status: RuleStatus.DRAFT,
      severity: input.severity,
      nonOverridable: input.nonOverridable,
      message: input.message,
      logic: input.logic,
      citedClauseIds: [...new Set(input.citedClauseIds)],
      createdAt: now,
    });

    return this.toDto(stored);
  }

  public async activateRuleVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
  ): Promise<ActivateRuleVersionResult | null> {
    const stored = this.rules.get(ruleId);
    if (!stored || stored.tenantId !== tenantId) {
      return null;
    }

    const target = stored.versions.find((v) => v.id === versionId);
    if (!target) {
      throw new NotFoundError('Target rule version not found');
    }
    if (target.status === RuleStatus.ARCHIVED) {
      throw new BadRequestError('Archived rule versions cannot be activated');
    }

    const supersededVersionId =
      stored.activeVersionId && stored.activeVersionId !== target.id
        ? stored.activeVersionId
        : null;

    for (const version of stored.versions) {
      if (version.status === RuleStatus.ACTIVE && version.id !== target.id) {
        version.status = RuleStatus.SUPERSEDED;
      }
    }
    target.status = RuleStatus.ACTIVE;
    stored.activeVersionId = target.id;
    stored.updatedAt = new Date().toISOString();

    return {
      rule: this.toDto(stored),
      activatedVersion: { ...target },
      supersededVersionId,
    };
  }

  public async rollbackRuleVersion(
    tenantId: string,
    ruleId: string,
    targetVersionId: string,
  ): Promise<RollbackRuleVersionResult | null> {
    const stored = this.rules.get(ruleId);
    if (!stored || stored.tenantId !== tenantId) {
      return null;
    }
    if (!stored.activeVersionId) {
      throw new BadRequestError('Rule does not have an active version to roll back from');
    }
    if (stored.activeVersionId === targetVersionId) {
      throw new BadRequestError('Target rule version is already active');
    }

    const target = stored.versions.find((v) => v.id === targetVersionId);
    if (!target) {
      throw new NotFoundError('Rollback target rule version not found');
    }

    const fromVersionId = stored.activeVersionId;
    for (const version of stored.versions) {
      if (version.id === fromVersionId) {
        version.status = RuleStatus.SUPERSEDED;
      }
    }
    target.status = RuleStatus.ACTIVE;
    stored.activeVersionId = target.id;
    stored.updatedAt = new Date().toISOString();

    return {
      rule: this.toDto(stored),
      fromVersionId,
      toVersion: { ...target },
    };
  }

  public async deleteRule(tenantId: string, ruleId: string): Promise<boolean> {
    const stored = this.rules.get(ruleId);
    if (!stored || stored.tenantId !== tenantId) {
      return false;
    }
    return this.rules.delete(ruleId);
  }

  public async listActiveEvaluatableRules(
    tenantId: string,
    taskType?: string,
  ): Promise<EvaluatableRule[]> {
    const result: EvaluatableRule[] = [];
    for (const stored of this.rules.values()) {
      if (stored.tenantId !== tenantId) continue;
      if (taskType && stored.taskType !== taskType) continue;
      if (!stored.activeVersionId) continue;
      const active = stored.versions.find((v) => v.id === stored.activeVersionId);
      if (!active || active.status !== RuleStatus.ACTIVE) continue;
      result.push({
        ruleId: stored.id,
        ruleVersionId: active.id,
        name: stored.name,
        logic: active.logic,
        severity: active.severity,
        message: active.message,
        nonOverridable: active.nonOverridable,
        citedClauseIds: [...active.citedClauseIds],
      });
    }
    return result;
  }
}

describe('rule-engine CRUD, NL compilation via AIGovernance, versioning, activation & rollback', () => {
  const passwordHash = bcrypt.hashSync(PASSWORD, 4);
  let ruleRepo: InMemoryRuleEngineRepository;
  let policyLookup: InMemoryPolicyLookup;
  let eventBus: DomainEventBus;
  let publishedEvents: DomainEvent[];
  let runGovernedCompletionMock: ReturnType<typeof vi.fn>;
  let app: ReturnType<typeof createApp>;
  let ruleEngineService: ReturnType<typeof createRuleEngineModule>['service'];

  beforeEach(() => {
    ruleRepo = new InMemoryRuleEngineRepository();
    policyLookup = new InMemoryPolicyLookup();
    eventBus = new DomainEventBus();
    publishedEvents = [];
    eventBus.subscribeAll((event) => {
      publishedEvents.push(event);
    });

    runGovernedCompletionMock = vi.fn(
      async (input: GovernedCompletionInput): Promise<GovernedCompletionResult> => {
        const userText = input.messages.find((m) => m.role === 'user')?.content ?? '';
        const isUrdu = userText.includes('بیس لاکھ') || userText.includes('ur');
        const content = JSON.stringify({
          logic: {
            and: [{ '>': [{ var: 'cashDepositPkr' }, 2000000] }, { missing: 'sourceOfFunds' }],
          },
          suggestedSeverity: Severity.HIGH,
          explanation: isUrdu
            ? 'Cash deposits above PKR 2,000,000 require sourceOfFunds declaration (Urdu rule compiled).'
            : 'Cash deposits above PKR 2,000,000 require sourceOfFunds declaration.',
        });

        return {
          content,
          maskedMessages: input.messages,
          summary: 'Compiled rule draft',
          suggestions: [],
          flags: [],
          citedClauseIds: [CLAUSE_1_ID],
          effectiveStatus: CheckStatus.COMPLIANT,
          abstained: false,
          confidence: {
            score: 0.9,
            abstained: false,
            threshold: 0.7,
            components: {
              sRet: 0.85,
              sRule: 1,
              sCons: 1,
              sGnd: 1,
              penaltyApplied: false,
              rawConfidence: 0.96,
            },
          },
          ruleAgreement: 'AGREES',
          overrodeAiSuggestion: false,
          anyStatementRemoved: false,
          conflicts: [],
          tierUsed: ModelTier.SMALL,
          provider: LlmProviderType.OLLAMA,
          modelName: 'llama3.1:8b',
          fallbackUsed: false,
          escalatedToLarge: false,
          attempts: [],
          usageLogs: [],
          redactedAuditPayload: {},
        };
      },
    );

    const tenancyIdentity = createTenancyIdentityModule({
      repository: new InMemoryAuthRepository(passwordHash),
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'test-jwt-secret-must-be-at-least-32-chars!!',
      cookieSecure: false,
      sessionInactivityMinutes: 30,
    });

    const ruleEngine = createRuleEngineModule({
      repository: ruleRepo,
      policyLookup,
      aiGovernance: {
        runGovernedCompletion: runGovernedCompletionMock,
      } as unknown as Pick<AIGovernanceFacade, 'runGovernedCompletion'>,
      eventBus,
      auth: tenancyIdentity,
    });
    ruleEngineService = ruleEngine.service;

    app = createApp({
      eventBus,
      tenancyIdentity,
      ruleEngine,
    });
  });

  async function loginAs(email: string): Promise<string[]> {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as unknown as string[];
  }

  it('enforces RBAC, validates JSON-Logic & cited clauses, and supports full rule CRUD', async () => {
    const officerCookies = await loginAs('officer@demobank.local');
    const agentCookies = await loginAs('agent@demobank.local');

    const basePayload = {
      policyPackId: PACK_ID,
      name: 'AML Cash Deposit Limit',
      description: 'Flag large cash deposits missing source of funds.',
      taskType: 'cash_deposit',
      severity: Severity.HIGH,
      nonOverridable: true,
      message: 'Source of funds is mandatory above PKR 2,000,000.',
      logic: {
        and: [
          { '>': [{ var: 'cashDepositPkr' }, 2000000] },
          { '!': { var: 'sourceOfFundsVerified' } },
        ],
      },
      citedClauseIds: [CLAUSE_1_ID],
    };

    // Frontline agent cannot create rules
    const forbidden = await request(app)
      .post('/api/v1/rules')
      .set('Cookie', agentCookies)
      .send(basePayload);
    expect(forbidden.status).toBe(403);

    // Unsafe JSON-Logic operator (`log`) is rejected
    const unsafe = await request(app)
      .post('/api/v1/rules')
      .set('Cookie', officerCookies)
      .send({
        ...basePayload,
        logic: { log: [{ var: 'cashDepositPkr' }] },
      });
    expect(unsafe.status).toBe(400);

    // Unknown cited clause ID outside pack is rejected
    const badClause = await request(app)
      .post('/api/v1/rules')
      .set('Cookie', officerCookies)
      .send({
        ...basePayload,
        citedClauseIds: ['99999999-9999-4999-8999-999999999999'],
      });
    expect(badClause.status).toBe(400);
    expect(badClause.body.error.code).toBe('INVALID_CITED_CLAUSES');

    // Create rule -> v1 DRAFT + RULE_CREATED ledger event
    const created = await request(app)
      .post('/api/v1/rules')
      .set('Cookie', officerCookies)
      .send(basePayload);
    expect(created.status).toBe(201);
    const rule = created.body.rule as RuleDto;
    expect(rule.latestVersion.versionNumber).toBe(1);
    expect(rule.latestVersion.status).toBe(RuleStatus.DRAFT);
    expect(rule.activeVersion).toBeNull();

    const createdEvent = publishedEvents.find((e) => e.type === DomainEventTypes.RULE_CREATED);
    expect(createdEvent).toBeDefined();
    expect(mapDomainEventToLedgerEventType(createdEvent!)).toBe(LedgerEventType.RULE_CREATED);

    // Frontline agent can read rules
    const listed = await request(app).get('/api/v1/rules').set('Cookie', agentCookies);
    expect(listed.status).toBe(200);
    expect(listed.body.rules).toHaveLength(1);

    // Delete rule
    const deleted = await request(app)
      .delete(`/api/v1/rules/${rule.id}`)
      .set('Cookie', officerCookies);
    expect(deleted.status).toBe(204);

    const missing = await request(app)
      .get(`/api/v1/rules/${rule.id}`)
      .set('Cookie', officerCookies);
    expect(missing.status).toBe(404);
  });

  it('compiles English and Urdu NL rules via AIGovernance, validates before human approval, and rejects invalid AI output', async () => {
    const officerCookies = await loginAs('officer@demobank.local');

    // 1. English NL rule compilation (never saved automatically)
    const enCompile = await request(app)
      .post('/api/v1/rules/compile')
      .set('Cookie', officerCookies)
      .send({
        policyPackId: PACK_ID,
        naturalLanguageText: 'Require source of funds when cash deposit exceeds PKR 2,000,000.',
        language: Language.EN,
        taskType: 'cash_deposit',
      });

    expect(enCompile.status).toBe(200);
    expect(enCompile.body.valid).toBe(true);
    expect(enCompile.body.suggestedSeverity).toBe(Severity.HIGH);
    expect(enCompile.body.referencedFields).toEqual(
      expect.arrayContaining(['cashDepositPkr', 'sourceOfFunds']),
    );
    expect(ruleRepo.rules.size).toBe(0);
    expect(runGovernedCompletionMock).toHaveBeenCalledTimes(1);

    // 2. Urdu NL rule compilation
    const urCompile = await request(app)
      .post('/api/v1/rules/compile')
      .set('Cookie', officerCookies)
      .send({
        policyPackId: PACK_ID,
        naturalLanguageText: 'بیس لاکھ روپے سے زیادہ نقد رقم جمع کروانے پر ذریعہ آمدن لازمی ہے۔',
        language: Language.UR,
        taskType: 'cash_deposit',
      });

    expect(urCompile.status).toBe(200);
    expect(urCompile.body.valid).toBe(true);
    expect(urCompile.body.explanation).toContain('Urdu');

    // 3. Invalid AI output (disallowed `log` operator) rejected with 422 before human review
    runGovernedCompletionMock.mockResolvedValueOnce({
      content: JSON.stringify({
        logic: { log: [{ var: 'cashDepositPkr' }] },
        suggestedSeverity: Severity.MEDIUM,
        explanation: 'Invalid expression',
      }),
    });

    const invalidCompile = await request(app)
      .post('/api/v1/rules/compile')
      .set('Cookie', officerCookies)
      .send({
        policyPackId: PACK_ID,
        naturalLanguageText: 'Invalid rule test',
        language: Language.EN,
        taskType: 'cash_deposit',
      });

    expect(invalidCompile.status).toBe(422);
    expect(invalidCompile.body.error.code).toBe('INVALID_COMPILED_RULE');
  });

  it('supports rule versioning, activation, real JSON-Logic batch evaluation, and one-click rollback with ledger events', async () => {
    const officerCookies = await loginAs('officer@demobank.local');

    // Create v1 (threshold > 2,000,000)
    const createRes = await request(app)
      .post('/api/v1/rules')
      .set('Cookie', officerCookies)
      .send({
        policyPackId: PACK_ID,
        name: 'Cash Deposit Threshold',
        taskType: 'cash_deposit',
        severity: Severity.HIGH,
        nonOverridable: false,
        message: 'Cash deposit exceeds PKR 2,000,000.',
        logic: { '>': [{ var: 'cashDepositPkr' }, 2_000_000] } as JsonLogicRule,
        citedClauseIds: [CLAUSE_1_ID],
      });
    const ruleV1 = createRes.body.rule as RuleDto;
    const v1Id = ruleV1.latestVersion.id;

    // Activate v1
    const actV1Res = await request(app)
      .post(`/api/v1/rules/${ruleV1.id}/versions/${v1Id}/activate`)
      .set('Cookie', officerCookies);
    expect(actV1Res.status).toBe(200);
    expect((actV1Res.body.rule as RuleDto).activeVersion?.versionNumber).toBe(1);

    // Create v2 (stricter threshold > 500,000 + regex CNIC clause) -> v1 stays ACTIVE while v2 is DRAFT
    const v2Res = await request(app)
      .patch(`/api/v1/rules/${ruleV1.id}`)
      .set('Cookie', officerCookies)
      .send({
        severity: Severity.CRITICAL,
        nonOverridable: true,
        message: 'Strict threshold: cash deposit exceeds PKR 500,000 or CNIC invalid.',
        logic: {
          or: [
            { '>': [{ var: 'cashDepositPkr' }, 500_000] },
            { '!': { matches: [{ var: 'cnic' }, '^\\d{5}-\\d{7}-\\d$'] } },
          ],
        } as JsonLogicRule,
        citedClauseIds: [CLAUSE_1_ID, CLAUSE_2_ID],
      });
    expect(v2Res.status).toBe(201);
    const ruleV2 = v2Res.body.rule as RuleDto;
    const v2Id = ruleV2.latestVersion.id;
    expect(ruleV2.latestVersion.versionNumber).toBe(2);
    expect(ruleV2.latestVersion.status).toBe(RuleStatus.DRAFT);
    expect(ruleV2.activeVersion?.id).toBe(v1Id);

    // Activate v2 -> supersedes v1
    const actV2Res = await request(app)
      .post(`/api/v1/rules/${ruleV1.id}/versions/${v2Id}/activate`)
      .set('Cookie', officerCookies);
    expect(actV2Res.status).toBe(200);
    expect((actV2Res.body.rule as RuleDto).activeVersion?.id).toBe(v2Id);

    // Active v2 triggers on PKR 1,000,000
    const evalV2 = await ruleEngineService.evaluateTaskSubmission(TENANT_ID, 'cash_deposit', {
      cashDepositPkr: 1_000_000,
      cnic: '12345-1234567-1',
    });
    expect(evalV2.triggeredFlags).toHaveLength(1);
    expect(evalV2.hasBlockingFlag).toBe(true);

    // One-click rollback back to v1
    const rollbackRes = await request(app)
      .post(`/api/v1/rules/${ruleV1.id}/rollback`)
      .set('Cookie', officerCookies)
      .send({
        targetVersionId: v1Id,
        reason: 'v2 threshold PKR 500k caused false positives at branch counters',
      });
    expect(rollbackRes.status).toBe(200);
    const rolledBack = rollbackRes.body.rule as RuleDto;
    expect(rolledBack.activeVersion?.id).toBe(v1Id);
    expect(rolledBack.activeVersion?.status).toBe(RuleStatus.ACTIVE);

    // Versions list confirms v2 is SUPERSEDED and v1 is ACTIVE again
    const versionsRes = await request(app)
      .get(`/api/v1/rules/${ruleV1.id}/versions`)
      .set('Cookie', officerCookies);
    expect(versionsRes.status).toBe(200);
    const versions = versionsRes.body.versions as RuleVersionDto[];
    expect(versions.find((v) => v.id === v2Id)?.status).toBe(RuleStatus.SUPERSEDED);
    expect(versions.find((v) => v.id === v1Id)?.status).toBe(RuleStatus.ACTIVE);

    // Active v1 now passes PKR 1,000,000
    const evalV1 = await ruleEngineService.evaluateTaskSubmission(TENANT_ID, 'cash_deposit', {
      cashDepositPkr: 1_000_000,
      cnic: '12345-1234567-1',
    });
    expect(evalV1.triggeredFlags).toHaveLength(0);

    // Verify ledger events emitted in sequence
    const activatedEvents = publishedEvents.filter(
      (e) => e.type === DomainEventTypes.RULE_ACTIVATED,
    );
    const rollbackEvent = publishedEvents.find((e) => e.type === DomainEventTypes.RULE_ROLLED_BACK);
    expect(activatedEvents).toHaveLength(2);
    expect(rollbackEvent).toBeDefined();
    expect(rollbackEvent?.payload).toMatchObject({
      ruleId: ruleV1.id,
      fromVersionId: v2Id,
      toVersionId: v1Id,
    });
    expect(mapDomainEventToLedgerEventType(rollbackEvent!)).toBe(LedgerEventType.RULE_ROLLED_BACK);
  });
});
