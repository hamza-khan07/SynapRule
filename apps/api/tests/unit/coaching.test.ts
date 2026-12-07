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
  Severity,
  TenantStatus,
  evaluateRulesBatch,
  mapDomainEventToLedgerEventType,
  type CoachingCheckResponse,
  type DomainEvent,
  type EvaluatableRule,
  type JsonLogicRule,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  createAIGovernanceModule,
  type CostGovernorRepository,
  type LLMProvider,
  type LlmCompletionRequest,
  type TenantGovernanceConfig,
} from '../../src/modules/ai-governance/index.js';
import {
  createCoachingModule,
  type CoachingRepository,
  type PolicyRetrievalPort,
  type RuleEvaluationPort,
  type SaveCoachingCheckInput,
} from '../../src/modules/coaching/index.js';
import type {
  ClauseDocumentInfo,
  HybridClauseCandidate,
} from '../../src/modules/policy-management/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const PACK_ID = '33333333-3333-4333-8333-333333333333';
const DOC_ID = '44444444-4444-4444-8444-444444444444';
const CLAUSE_1_ID = '55555555-5555-4555-8555-555555555555';
const RULE_1_ID = '66666666-6666-4666-8666-666666666666';
const RULE_VER_1_ID = '77777777-7777-4777-8777-777777777777';
const PASSWORD = 'ChangeMeCoach!123';

class InMemoryAuthRepository implements TenancyIdentityRepository {
  private readonly byEmail = new Map<string, AuthLookupUserRow>();
  private readonly byId = new Map<string, ActiveAuthUserRecord>();

  constructor(passwordHash: string) {
    const email = 'agent@demobank.local';
    this.byEmail.set(email, {
      id: AGENT_ID,
      tenantId: TENANT_ID,
      tenantSlug: 'demo-bank',
      tenantStatus: TenantStatus.ACTIVE,
      roleName: RoleName.FRONTLINE_AGENT,
      email,
      passwordHash,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 0,
    });
    this.byId.set(AGENT_ID, {
      id: AGENT_ID,
      tenantId: TENANT_ID,
      tenantSlug: 'demo-bank',
      tenantStatus: TenantStatus.ACTIVE,
      email,
      fullName: 'Frontline Agent',
      role: RoleName.FRONTLINE_AGENT,
      teamId: null,
      language: Language.EN,
      isActive: true,
      tokenVersion: 0,
    });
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

class InMemoryGovRepo implements CostGovernorRepository {
  public config: TenantGovernanceConfig = {
    budgetDailyUsd: 10,
    budgetMonthlyUsd: 100,
    confidenceThreshold: 0.7,
    dataSovereign: true,
    providerOrder: [LlmProviderType.OLLAMA],
  };

  public async getTenantBudgetAndSpend() {
    return {
      limits: {
        budgetDailyUsd: this.config.budgetDailyUsd,
        budgetMonthlyUsd: this.config.budgetMonthlyUsd,
      },
      spend: { dailySpentUsd: 0, monthlySpentUsd: 0 },
    };
  }
  public async getTenantGovernanceConfig() {
    return { ...this.config };
  }
  public async insertUsageLog(input: Parameters<CostGovernorRepository['insertUsageLog']>[0]) {
    return {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...input,
    };
  }
}

class InMemoryCoachingRepository implements CoachingRepository {
  public readonly checks = new Map<string, CoachingCheckResponse>();
  public readonly byIdempotency = new Map<string, CoachingCheckResponse>();

  public async findByIdempotencyKey(_tid: string, key: string) {
    return this.byIdempotency.get(key) ?? null;
  }

  public async getCheckById(_tid: string, checkId: string) {
    return this.checks.get(checkId) ?? null;
  }

  public async saveCheckResult(input: SaveCoachingCheckInput): Promise<CoachingCheckResponse> {
    const submissionId = crypto.randomUUID();
    const checkId = crypto.randomUUID();
    const response: CoachingCheckResponse = {
      submissionId,
      checkId,
      submissionStatus: input.submissionStatus,
      checkStatus: input.checkStatus,
      tierUsed: input.tierUsed,
      confidence: input.confidence,
      abstained: input.abstained,
      advisoryNotice: input.advisoryNotice,
      flags: input.flags.map((f) => ({
        id: crypto.randomUUID(),
        ruleId: f.ruleId,
        fieldName: f.fieldName,
        severity: f.severity,
        status: f.status,
        reason: f.reason,
        nonOverridable: f.nonOverridable,
        confidence: f.confidence,
        citations: f.citations,
      })),
      suggestions: input.suggestions,
      createdAt: new Date().toISOString(),
    };
    this.checks.set(checkId, response);
    if (input.idempotencyKey) {
      this.byIdempotency.set(input.idempotencyKey, response);
    }
    return response;
  }
}

describe('coaching checks (Algorithm 1) & Ask the Policy (FR-5.1, FR-5.4, FR-5.6, FR-5.7)', () => {
  const passwordHash = bcrypt.hashSync(PASSWORD, 4);
  let eventBus: DomainEventBus;
  let emittedEvents: DomainEvent[];
  let coachingRepo: InMemoryCoachingRepository;
  let govRepo: InMemoryGovRepo;
  let activeRules: EvaluatableRule[];
  let retrieveInScope: boolean;
  let retrieveScore: number;
  let aiServiceCalls: string[];
  let fakeOllamaComplete: ReturnType<typeof vi.fn>;
  let app: ReturnType<typeof createApp>;

  const clauseDoc: ClauseDocumentInfo = {
    clauseId: CLAUSE_1_ID,
    documentId: DOC_ID,
    documentTitle: 'Demo Bank AML SOP 2026',
    policyPackId: PACK_ID,
    sectionNo: '2.1',
    heading: 'Cash Deposit Source Verification',
    body: 'Collect verified source of funds for any cash deposit exceeding PKR 2,000,000.',
  };

  beforeEach(() => {
    eventBus = new DomainEventBus();
    emittedEvents = [];
    eventBus.subscribeAll((ev) => {
      emittedEvents.push(ev);
    });

    coachingRepo = new InMemoryCoachingRepository();
    govRepo = new InMemoryGovRepo();
    retrieveInScope = true;
    retrieveScore = 0.88;
    aiServiceCalls = [];

    activeRules = [
      {
        ruleId: RULE_1_ID,
        ruleVersionId: RULE_VER_1_ID,
        name: 'Cash Deposit Threshold',
        logic: {
          and: [
            { '>': [{ var: 'cashDepositPkr' }, 2_000_000] },
            { '!': { var: 'sourceOfFundsVerified' } },
          ],
        } as JsonLogicRule,
        severity: Severity.HIGH,
        message: 'Cash deposits above PKR 2,000,000 require verified source of funds.',
        nonOverridable: true,
        citedClauseIds: [CLAUSE_1_ID],
      },
    ];

    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      aiServiceCalls.push(target);

      if (target.endsWith('/embed')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { texts: string[] };
        return new Response(
          JSON.stringify({
            model: 'intfloat/multilingual-e5-small',
            dimension: 384,
            count: body.texts.length,
            embeddings: body.texts.map(() => Array.from({ length: 384 }, () => 0.03)),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (target.endsWith('/retrieve')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { query: string; top_k?: number };
        expect(body.query).not.toContain('12345-1234567-1');
        return new Response(
          JSON.stringify({
            query: body.query,
            results: retrieveInScope
              ? [
                  {
                    clause_id: CLAUSE_1_ID,
                    section_no: '2.1',
                    heading: 'Cash Deposit Source Verification',
                    body: clauseDoc.body,
                    score: retrieveScore,
                    rrf_score: 0.032,
                    keyword_rank: 1,
                    vector_rank: 1,
                    rank: 1,
                  },
                ]
              : [],
            count: retrieveInScope ? 1 : 0,
            top_k: body.top_k ?? 5,
            in_scope: retrieveInScope,
            best_score: retrieveScore,
            threshold: 0.05,
            model: 'cross-encoder/mmarco-mMiniLMv2-L12-H384-v1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('Not found', { status: 404 });
    });

    fakeOllamaComplete = vi.fn(async (req: LlmCompletionRequest) => {
      const prompt = req.messages.map((m) => m.content).join('\n');
      expect(prompt).not.toContain('12345-1234567-1');

      if (prompt.includes('Ask the Policy')) {
        return {
          provider: LlmProviderType.OLLAMA,
          modelName: 'llama3.1:8b',
          content: JSON.stringify({
            answer:
              'PKR 2,000,000 se zyada cash deposit par verified source of funds zaroori hai (Clause 2.1).',
            citedClauseIds: [CLAUSE_1_ID],
            followUpSuggestions: ['Source of funds documents ki list dekhein?'],
          }),
          promptTokens: 200,
          completionTokens: 60,
          costUsd: 0,
          latencyMs: 30,
        };
      }

      return {
        provider: LlmProviderType.OLLAMA,
        modelName: 'llama3.1:8b',
        content: JSON.stringify({
          summary: 'CNIC <<PII_CNIC_1>> معاملے میں ذرائع آمدن کی تصدیق ضروری ہے۔',
          compliantClaim: false,
          suggestions: ['ذرائع آمدن کی دستاویز منسلک کریں۔'],
          citedClauseIds: [CLAUSE_1_ID],
          flags: [],
        }),
        promptTokens: 220,
        completionTokens: 70,
        costUsd: 0,
        latencyMs: 35,
      };
    });

    const fakeOllamaProvider: LLMProvider = {
      providerType: LlmProviderType.OLLAMA,
      modelName: 'llama3.1:8b',
      isAvailable: () => true,
      complete: fakeOllamaComplete,
    };

    const aiGovernance = createAIGovernanceModule({
      costGovernorRepository: govRepo,
      aiServiceBaseUrl: 'http://ai.internal:8000',
      ollamaProvider: fakeOllamaProvider,
      fetchImpl: fetchMock as unknown as typeof fetch,
      eventBus,
    });

    const ruleEngine: RuleEvaluationPort = {
      getActiveEvaluatableRules: async () => activeRules,
      evaluateTaskSubmission: async (_tid, _taskType, fields) =>
        evaluateRulesBatch(activeRules, fields),
    };

    const policyRetrieval: PolicyRetrievalPort = {
      getClausesWithDocumentsByIds: async (_tid, ids) =>
        ids.includes(CLAUSE_1_ID) ? [clauseDoc] : [],
      searchHybridClauseCandidates: async () => [
        {
          ...clauseDoc,
          keywordRank: 1,
          vectorRank: 1,
        } satisfies HybridClauseCandidate,
      ],
    };

    const tenancyIdentity = createTenancyIdentityModule({
      repository: new InMemoryAuthRepository(passwordHash),
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'coaching-test-secret-must-be-at-least-32-chars',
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

    app = createApp({
      eventBus,
      tenancyIdentity,
      coaching,
    });
  });

  async function loginAgent(): Promise<string[]> {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'agent@demobank.local', password: PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as unknown as string[];
  }

  it('resolves decisive deterministic rules under tierUsed=RULES with hydrated citations, idempotency & ledger event', async () => {
    const cookies = await loginAgent();

    const res = await request(app)
      .post('/api/v1/checks')
      .set('Cookie', cookies)
      .send({
        taskType: 'cash_deposit',
        policyPackId: PACK_ID,
        language: Language.EN,
        idempotencyKey: 'check-idem-001',
        fields: {
          cashDepositPkr: 2_500_000,
          sourceOfFundsVerified: false,
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.tierUsed).toBe(ModelTier.RULES);
    expect(res.body.checkStatus).toBe(CheckStatus.FLAGGED);
    expect(res.body.confidence).toBe(1);
    expect(res.body.abstained).toBe(false);
    expect(res.body.advisoryNotice).toContain('Advisory only');
    expect(res.body.flags).toHaveLength(1);
    expect(res.body.flags[0]?.citations[0]).toMatchObject({
      clauseId: CLAUSE_1_ID,
      documentTitle: 'Demo Bank AML SOP 2026',
      sectionNo: '2.1',
    });

    // Rules path must NOT call /embed, /retrieve, or LLM
    expect(aiServiceCalls).toHaveLength(0);
    expect(fakeOllamaComplete).not.toHaveBeenCalled();

    // Idempotent replay returns same checkId
    const replay = await request(app)
      .post('/api/v1/checks')
      .set('Cookie', cookies)
      .send({
        taskType: 'cash_deposit',
        language: Language.EN,
        idempotencyKey: 'check-idem-001',
        fields: { cashDepositPkr: 2_500_000, sourceOfFundsVerified: false },
      });
    expect(replay.status).toBe(200);
    expect(replay.body.checkId).toBe(res.body.checkId);

    // Ledger event recorded
    const checkEvent = emittedEvents.find(
      (e) => e.type === DomainEventTypes.COACHING_CHECK_COMPLETED,
    );
    expect(checkEvent).toBeDefined();
    expect(mapDomainEventToLedgerEventType(checkEvent!)).toBe(LedgerEventType.CHECK_RESULT);
  });

  it('runs AI-assisted Algorithm 1 path for narrative submissions with PII masking, Urdu response, and abstention below threshold', async () => {
    const cookies = await loginAgent();
    // Low retrieval score drives Algorithm 2 confidence below 0.7 threshold -> ABSTAINED
    retrieveScore = 0.2;
    govRepo.config.confidenceThreshold = 0.9;

    const res = await request(app)
      .post('/api/v1/checks')
      .set('Cookie', cookies)
      .send({
        taskType: 'cash_deposit',
        policyPackId: PACK_ID,
        language: Language.UR,
        fields: {
          cashDepositPkr: 2_500_000,
          sourceOfFundsVerified: false,
          notes: 'Customer CNIC 12345-1234567-1 brought large cash bag without receipt.',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.tierUsed).toBe(ModelTier.LOCAL);
    expect(res.body.abstained).toBe(true);
    expect(res.body.checkStatus).toBe(CheckStatus.ABSTAINED);
    expect(res.body.confidence).toBeLessThan(0.9);
    expect(res.body.advisoryNotice).toContain('انتباہ');
    expect(res.body.flags).toHaveLength(1);
    expect(res.body.flags[0]?.citations[0]?.clauseId).toBe(CLAUSE_1_ID);
    expect(aiServiceCalls.some((u) => u.endsWith('/embed'))).toBe(true);
    expect(aiServiceCalls.some((u) => u.endsWith('/retrieve'))).toBe(true);
    expect(fakeOllamaComplete).toHaveBeenCalledTimes(1);
  });

  it('answers grounded Ask the Policy queries in Roman-Urdu with citations (FR-5.6)', async () => {
    const cookies = await loginAgent();

    const res = await request(app).post('/api/v1/coaching/ask').set('Cookie', cookies).send({
      policyPackId: PACK_ID,
      question: 'PKR 20 lakh se zyada cash deposit par kya document chahiye?',
      language: Language.ROMAN_URDU,
    });

    expect(res.status).toBe(200);
    expect(res.body.declinedOutOfScope).toBe(false);
    expect(res.body.answer).toContain('verified source of funds');
    expect(res.body.citations).toHaveLength(1);
    expect(res.body.citations[0]).toMatchObject({
      clauseId: CLAUSE_1_ID,
      documentTitle: 'Demo Bank AML SOP 2026',
      sectionNo: '2.1',
    });
    expect(res.body.advisoryNotice).toContain('mashwarati');
  });

  it('politely declines out-of-scope Ask the Policy queries in EN/UR/Roman-Urdu without calling LLM (FR-5.7)', async () => {
    const cookies = await loginAgent();
    retrieveInScope = false;
    retrieveScore = 0.02;

    const enRes = await request(app)
      .post('/api/v1/coaching/ask')
      .set('Cookie', cookies)
      .send({ question: 'Who won the cricket match yesterday?', language: Language.EN });
    expect(enRes.status).toBe(200);
    expect(enRes.body.declinedOutOfScope).toBe(true);
    expect(enRes.body.citations).toEqual([]);
    expect(enRes.body.answer.toLowerCase()).toContain('decline');

    const urRes = await request(app)
      .post('/api/v1/coaching/ask')
      .set('Cookie', cookies)
      .send({ question: 'کل کرکٹ میچ کس نے جیتا؟', language: Language.UR });
    expect(urRes.status).toBe(200);
    expect(urRes.body.declinedOutOfScope).toBe(true);
    expect(urRes.body.answer).toContain('معذرت');

    const romanRes = await request(app)
      .post('/api/v1/coaching/ask')
      .set('Cookie', cookies)
      .send({ question: 'Kal match kis ne jeeta?', language: Language.ROMAN_URDU });
    expect(romanRes.status).toBe(200);
    expect(romanRes.body.declinedOutOfScope).toBe(true);
    expect(romanRes.body.answer).toContain('Maazrat');

    // Out-of-scope refusal must not call LLM
    expect(fakeOllamaComplete).not.toHaveBeenCalled();
  });
});
