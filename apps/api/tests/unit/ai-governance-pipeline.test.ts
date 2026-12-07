import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CheckStatus,
  DomainEventTypes,
  LlmProviderType,
  ModelTier,
  Severity,
  type AiUsageLogDto,
} from '@synaprule/shared';
import { DomainEventBus } from '../../src/shared/events/bus.js';
import {
  CloudLLMAdapter,
  ConfidenceScorer,
  DeterministicValidator,
  ModelRouter,
  OllamaLLMAdapter,
  createAIGovernanceModule,
  type CostGovernorRepository,
  type LLMProvider,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type RecordAiUsageInput,
  type TenantGovernanceConfig,
} from '../../src/modules/ai-governance/index.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const CLAUSE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLAUSE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CLAUSE_FAKE = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

class InMemoryGovRepository implements CostGovernorRepository {
  public config: TenantGovernanceConfig;
  public readonly logs: Array<AiUsageLogDto & { createdAtDate: Date }> = [];

  constructor(overrides: Partial<TenantGovernanceConfig> = {}) {
    this.config = {
      budgetDailyUsd: 5,
      budgetMonthlyUsd: 50,
      confidenceThreshold: 0.7,
      dataSovereign: false,
      providerOrder: [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
      ...overrides,
    };
  }

  public async getTenantBudgetAndSpend(tenantId: string, dayStartUtc: Date, monthStartUtc: Date) {
    if (tenantId !== TENANT_ID) {
      return null;
    }
    const dailySpentUsd = this.logs
      .filter((l) => l.createdAtDate >= dayStartUtc)
      .reduce((acc, l) => acc + l.costUsd, 0);
    const monthlySpentUsd = this.logs
      .filter((l) => l.createdAtDate >= monthStartUtc)
      .reduce((acc, l) => acc + l.costUsd, 0);

    return {
      limits: {
        budgetDailyUsd: this.config.budgetDailyUsd,
        budgetMonthlyUsd: this.config.budgetMonthlyUsd,
      },
      spend: { dailySpentUsd, monthlySpentUsd },
    };
  }

  public async getTenantGovernanceConfig(tenantId: string) {
    if (tenantId !== TENANT_ID) {
      return null;
    }
    return { ...this.config };
  }

  public async insertUsageLog(input: RecordAiUsageInput): Promise<AiUsageLogDto> {
    const now = new Date();
    const row: AiUsageLogDto & { createdAtDate: Date } = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      modelTier: input.modelTier,
      provider: input.provider,
      modelName: input.modelName,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      costUsd: input.costUsd,
      latencyMs: input.latencyMs,
      createdAt: now.toISOString(),
      createdAtDate: now,
    };
    this.logs.push(row);
    return row;
  }
}

class FakeLlmProvider implements LLMProvider {
  public readonly calls: LlmCompletionRequest[] = [];

  constructor(
    public readonly providerType: LlmProviderType,
    public readonly modelName: string,
    private readonly handler: (req: LlmCompletionRequest) => Promise<LlmCompletionResponse>,
    private readonly available = true,
  ) {}

  public isAvailable(): boolean {
    return this.available;
  }

  public async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    this.calls.push(request);
    return this.handler(request);
  }
}

describe('CloudLLMAdapter & OllamaLLMAdapter', () => {
  it('calls OpenAI-compatible Cloud API and reports 503 when API key is missing', async () => {
    const unconfigured = new CloudLLMAdapter({
      baseUrl: 'https://llm.example.test/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
    });
    expect(unconfigured.isAvailable()).toBe(false);
    await expect(
      unconfigured.complete({
        tenantId: TENANT_ID,
        tier: ModelTier.SMALL,
        messages: [{ role: 'user', content: 'Hello' }],
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'LLM_PROVIDER_UNAVAILABLE' });

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          model: 'gpt-4o-mini',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Checked',
                  selfConfidence: 0.85,
                }),
              },
            },
          ],
          usage: { prompt_tokens: 1000, completion_tokens: 500 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const cloud = new CloudLLMAdapter({
      baseUrl: 'https://llm.example.test/v1',
      apiKey: 'test-synthetic-key',
      model: 'gpt-4o-mini',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await cloud.complete({
      tenantId: TENANT_ID,
      tier: ModelTier.SMALL,
      messages: [{ role: 'user', content: 'Verify policy' }],
      jsonMode: true,
    });

    expect(res.provider).toBe(LlmProviderType.CLOUD);
    expect(res.promptTokens).toBe(1000);
    expect(res.completionTokens).toBe(500);
    expect(res.costUsd).toBeGreaterThan(0);
    expect(res.selfConfidence).toBe(0.85);
  });

  it('calls Ollama /api/chat with zero external API cost', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe('http://ollama.local:11434/api/chat');
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(body.stream).toBe(false);
      return new Response(
        JSON.stringify({
          model: 'llama3.1:8b',
          message: { content: 'Compliant draft' },
          prompt_eval_count: 250,
          eval_count: 80,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const ollama = new OllamaLLMAdapter({
      baseUrl: 'http://ollama.local:11434',
      model: 'llama3.1:8b',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await ollama.complete({
      tenantId: TENANT_ID,
      tier: ModelTier.LOCAL,
      messages: [{ role: 'user', content: 'Check rule' }],
    });

    expect(res.provider).toBe(LlmProviderType.OLLAMA);
    expect(res.costUsd).toBe(0);
    expect(res.promptTokens).toBe(250);
    expect(res.completionTokens).toBe(80);
  });
});

describe('ModelRouter strategy & fallback', () => {
  it('falls back from failing primary Ollama provider to Cloud provider', async () => {
    const failingOllama = new FakeLlmProvider(LlmProviderType.OLLAMA, 'llama3.1:8b', async () => {
      throw new Error('Ollama timeout');
    });
    const workingCloud = new FakeLlmProvider(LlmProviderType.CLOUD, 'gpt-4o-mini', async () => ({
      provider: LlmProviderType.CLOUD,
      modelName: 'gpt-4o-mini',
      content: '{"summary":"Fallback cloud response"}',
      promptTokens: 120,
      completionTokens: 40,
      costUsd: 0.002,
      latencyMs: 50,
      selfConfidence: 0.9,
    }));

    const router = new ModelRouter({
      ollamaProvider: failingOllama,
      cloudProvider: workingCloud,
    });

    const res = await router.routeAndComplete({
      tenantId: TENANT_ID,
      messages: [{ role: 'user', content: 'Evaluate check' }],
      dataSovereign: false,
      providerOrder: [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
      budgetAllowsCloud: true,
    });

    expect(res.fallbackUsed).toBe(true);
    expect(res.response.provider).toBe(LlmProviderType.CLOUD);
    expect(res.tierUsed).toBe(ModelTier.SMALL);
    expect(res.attempts).toHaveLength(2);
    expect(res.attempts[0]?.success).toBe(false);
    expect(res.attempts[1]?.fallbackFrom).toBe(LlmProviderType.OLLAMA);
  });

  it('never routes or falls back to Cloud when dataSovereign is enabled', async () => {
    const failingOllama = new FakeLlmProvider(LlmProviderType.OLLAMA, 'llama3.1:8b', async () => {
      throw new Error('Local node busy');
    });
    const cloudSpy = new FakeLlmProvider(LlmProviderType.CLOUD, 'gpt-4o-mini', async () => ({
      provider: LlmProviderType.CLOUD,
      modelName: 'gpt-4o-mini',
      content: 'Should not run',
      promptTokens: 10,
      completionTokens: 10,
      costUsd: 0.001,
      latencyMs: 10,
    }));

    const router = new ModelRouter({
      ollamaProvider: failingOllama,
      cloudProvider: cloudSpy,
    });

    await expect(
      router.routeAndComplete({
        tenantId: TENANT_ID,
        messages: [{ role: 'user', content: 'Sensitive check' }],
        dataSovereign: true,
        providerOrder: [LlmProviderType.CLOUD, LlmProviderType.OLLAMA],
        budgetAllowsCloud: true,
      }),
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(cloudSpy.calls).toHaveLength(0);
  });

  it('falls back to local Ollama when paid budget is exhausted (FR-4.3) and escalates low-confidence SMALL to LARGE', async () => {
    const ollama = new FakeLlmProvider(LlmProviderType.OLLAMA, 'llama3.1:8b', async () => ({
      provider: LlmProviderType.OLLAMA,
      modelName: 'llama3.1:8b',
      content: 'Local budget fallback answer',
      promptTokens: 90,
      completionTokens: 30,
      costUsd: 0,
      latencyMs: 25,
    }));
    const cloud = new FakeLlmProvider(LlmProviderType.CLOUD, 'gpt-4o-mini', async (req) => ({
      provider: LlmProviderType.CLOUD,
      modelName: req.tier === ModelTier.LARGE ? 'gpt-4o' : 'gpt-4o-mini',
      content: req.tier === ModelTier.LARGE ? 'Large escalated answer' : 'Small uncertain answer',
      promptTokens: 100,
      completionTokens: 40,
      costUsd: req.tier === ModelTier.LARGE ? 0.02 : 0.001,
      latencyMs: 40,
      selfConfidence: req.tier === ModelTier.LARGE ? 0.92 : 0.55,
    }));

    const router = new ModelRouter({ ollamaProvider: ollama, cloudProvider: cloud });

    // 1. Exhausted Cloud budget forces local Ollama only
    const budgetFallback = await router.routeAndComplete({
      tenantId: TENANT_ID,
      messages: [{ role: 'user', content: 'Check 1' }],
      dataSovereign: false,
      providerOrder: [LlmProviderType.CLOUD, LlmProviderType.OLLAMA],
      budgetAllowsCloud: false,
    });
    expect(budgetFallback.response.provider).toBe(LlmProviderType.OLLAMA);
    expect(budgetFallback.tierUsed).toBe(ModelTier.LOCAL);
    expect(cloud.calls).toHaveLength(0);

    // 2. SMALL response with selfConfidence 0.55 (< 0.7) escalates to LARGE Cloud
    const escalated = await router.routeAndComplete({
      tenantId: TENANT_ID,
      messages: [{ role: 'user', content: 'Check 2' }],
      dataSovereign: false,
      providerOrder: [LlmProviderType.CLOUD, LlmProviderType.OLLAMA],
      budgetAllowsCloud: true,
    });
    expect(escalated.escalatedToLarge).toBe(true);
    expect(escalated.tierUsed).toBe(ModelTier.LARGE);
    expect(escalated.response.modelName).toBe('gpt-4o');
    expect(escalated.attempts).toHaveLength(2);
  });
});

describe('DeterministicValidator (rules always win) & ConfidenceScorer (SRDS Algorithm 2)', () => {
  it('enforces violated deterministic rules over compliant AI claim and drops hallucinated citations', () => {
    const validator = new DeterministicValidator();
    const res = validator.reconcile({
      draft: {
        summary: 'Looks compliant overall.',
        compliantClaim: true,
        suggestions: ['Proceed with onboarding.'],
        citedClauseIds: [CLAUSE_A, CLAUSE_FAKE],
        flags: [
          {
            ruleId: 'rule-passed',
            fieldName: 'pepCheck',
            severity: Severity.LOW,
            reason: 'AI thinks PEP failed',
            citedClauseIds: [CLAUSE_A],
          },
          {
            fieldName: 'miscNote',
            severity: Severity.INFO,
            reason: 'Ungrounded note',
            citedClauseIds: [CLAUSE_FAKE],
          },
        ],
      },
      ruleSignals: [
        {
          ruleId: 'rule-kyc',
          fieldName: 'cnic',
          severity: Severity.HIGH,
          violated: true,
          reason: 'CNIC format invalid for KYC.',
          nonOverridable: true,
          clauseIds: [CLAUSE_B],
        },
        {
          ruleId: 'rule-passed',
          fieldName: 'pepCheck',
          severity: Severity.MEDIUM,
          violated: false,
          reason: 'PEP check passed.',
        },
      ],
      constraints: [
        {
          type: 'numeric_threshold',
          id: 'rule-cash-limit',
          fieldName: 'cashAmount',
          max: 2_000_000,
          severity: Severity.CRITICAL,
          reason: 'Cash deposit exceeds PKR 2,000,000 reporting threshold.',
        },
      ],
      submissionFields: {
        cnic: 'bad-cnic',
        pepCheck: 'clear',
        cashAmount: 2_500_000,
      },
      validClauseIds: [CLAUSE_A, CLAUSE_B],
    });

    expect(res.effectiveStatus).toBe(CheckStatus.FLAGGED);
    expect(res.ruleAgreement).toBe('CONFLICT');
    expect(res.overrodeAiSuggestion).toBe(true);
    expect(res.anyStatementRemoved).toBe(true);
    expect(res.flags.filter((f) => f.source === 'RULE')).toHaveLength(2);
    expect(res.flags.some((f) => f.ruleId === 'rule-passed')).toBe(false);
    expect(res.citedClauseIds).toEqual([CLAUSE_A, CLAUSE_B]);
  });

  it('calculates exact SRDS Algorithm 2 score, 0.8 penalty, and abstains below threshold', () => {
    const scorer = new ConfidenceScorer();

    // sRet = mean([0.9, 0.8, 0.7]) = 0.8
    // sRule = 1 (AGREES)
    // sCons = 2/3 (2 of 3 samples match) = 0.666667
    // sGnd = 4/4 = 1
    // raw = 0.30*0.8 + 0.25*1 + 0.20*(2/3) + 0.25*1 = 0.24 + 0.25 + 0.133333 + 0.25 = 0.873333
    const high = scorer.score({
      citedClauseScores: [0.4, 0.8, 0.9, 0.7],
      ruleAgreement: 'AGREES',
      sampledAnswers: [
        { flags: ['KYC'], citedClauseIds: [CLAUSE_A] },
        { flags: ['KYC'], citedClauseIds: [CLAUSE_A] },
        { flags: ['AML'], citedClauseIds: [CLAUSE_B] },
      ],
      grounding: { entailedStatements: 4, totalStatements: 4 },
      confidenceThreshold: 0.7,
    });

    expect(high.score).toBe(0.87);
    expect(high.abstained).toBe(false);
    expect(high.components.sRet).toBeCloseTo(0.8, 5);
    expect(high.components.sRule).toBe(1);
    expect(high.components.sCons).toBeCloseTo(2 / 3, 5);
    expect(high.components.sGnd).toBe(1);

    // With statement removed (x0.8) and rule conflict (sRule=0), drops below 0.7 -> ABSTAINED
    const low = scorer.score({
      citedClauseScores: [0.5, 0.5],
      ruleAgreement: 'CONFLICT',
      selfConsistencyRatio: 0.5,
      grounding: { entailedStatements: 2, totalStatements: 4, anyStatementRemoved: true },
      confidenceThreshold: 0.7,
    });

    // 0.30*0.5 + 0.25*0 + 0.20*0.5 + 0.25*0.5 = 0.15 + 0 + 0.10 + 0.125 = 0.375 * 0.8 = 0.30
    expect(low.score).toBe(0.3);
    expect(low.abstained).toBe(true);
    expect(low.components.penaltyApplied).toBe(true);
  });
});

describe('AIGovernanceFacade full 7-step pipeline with fake LLM adapters', () => {
  it('masks PII, falls back on provider error, enforces rules, abstains below threshold, unmasks output, and records usage + ledger event', async () => {
    const repo = new InMemoryGovRepository({
      confidenceThreshold: 0.7,
      dataSovereign: false,
      providerOrder: [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
    });
    const eventBus = new DomainEventBus();
    const publishedEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    eventBus.subscribeAll(async (event) => {
      publishedEvents.push({
        type: event.type,
        payload: event.payload as Record<string, unknown>,
      });
    });

    const failingOllama = new FakeLlmProvider(LlmProviderType.OLLAMA, 'llama3.1:8b', async () => {
      throw new Error('Ollama temporarily down');
    });

    let seenPromptByCloud = '';
    const fakeCloud = new FakeLlmProvider(LlmProviderType.CLOUD, 'gpt-4o-mini', async (req) => {
      seenPromptByCloud = req.messages.map((m) => m.content).join('\n');
      return {
        provider: LlmProviderType.CLOUD,
        modelName: 'gpt-4o-mini',
        content: JSON.stringify({
          summary: 'Customer <<PII_NAME_1>> with CNIC <<PII_CNIC_1>> looks compliant.',
          compliantClaim: true,
          suggestions: ['Verify <<PII_PHONE_1>> once.'],
          citedClauseIds: [CLAUSE_A, CLAUSE_FAKE],
          flags: [],
        }),
        promptTokens: 310,
        completionTokens: 95,
        costUsd: 0.0042,
        latencyMs: 65,
        selfConfidence: 0.88,
      };
    });

    const { facade } = createAIGovernanceModule({
      costGovernorRepository: repo,
      aiServiceBaseUrl: 'http://ai.internal:8000',
      ollamaProvider: failingOllama,
      cloudProvider: fakeCloud,
      eventBus,
    });

    const result = await facade.runGovernedCompletion({
      tenantId: TENANT_ID,
      actorUserId: USER_ID,
      knownNames: ['Bilal Ahmed'],
      messages: [
        { role: 'system', content: 'Assess policy adherence conservatively.' },
        {
          role: 'user',
          content: 'Customer Bilal Ahmed, CNIC 12345-1234567-1, mobile 0300-1234567.',
        },
      ],
      ruleSignals: [
        {
          ruleId: 'rule-aml-1',
          fieldName: 'sourceOfFunds',
          severity: Severity.HIGH,
          violated: true,
          reason: 'Missing mandatory Source of Funds declaration.',
          nonOverridable: true,
          clauseIds: [CLAUSE_A],
        },
      ],
      citedClauses: [{ clauseId: CLAUSE_A, score: 0.55 }],
      grounding: { entailedStatements: 1, totalStatements: 2 },
      auditContext: {
        submissionId: '33333333-3333-4333-8333-333333333333',
        checkId: '44444444-4444-4444-8444-444444444444',
      },
    });

    // 1. Outgoing prompt never exposes raw PII to the LLM adapter
    expect(seenPromptByCloud).not.toContain('12345-1234567-1');
    expect(seenPromptByCloud).not.toContain('0300-1234567');
    expect(seenPromptByCloud).not.toContain('Bilal Ahmed');
    expect(seenPromptByCloud).toContain('<<PII_CNIC_1>>');
    expect(seenPromptByCloud).toContain('<<PII_PHONE_1>>');
    expect(seenPromptByCloud).toContain('<<PII_NAME_1>>');

    // 2. Fallback + deterministic override + citation filtering + abstention below 0.7
    expect(result.fallbackUsed).toBe(true);
    expect(result.provider).toBe(LlmProviderType.CLOUD);
    expect(result.overrodeAiSuggestion).toBe(true);
    expect(result.anyStatementRemoved).toBe(true);
    expect(result.ruleAgreement).toBe('CONFLICT');
    expect(result.flags).toHaveLength(1);
    expect(result.flags[0]?.source).toBe('RULE');
    expect(result.abstained).toBe(true);
    expect(result.effectiveStatus).toBe(CheckStatus.ABSTAINED);
    expect(result.confidence.score).toBeLessThan(0.7);

    // 3. Unmask restores tokens in user-facing output
    expect(result.suggestions.join(' ')).toContain('0300-1234567');
    expect(result.content).toContain('Bilal Ahmed');
    expect(result.content).toContain('12345-1234567-1');

    // 4. Usage log written and redacted audit payload has zero raw PII
    expect(repo.logs).toHaveLength(1);
    expect(repo.logs[0]?.modelName).toBe('gpt-4o-mini');
    expect(JSON.stringify(result.redactedAuditPayload)).not.toContain('12345-1234567-1');
    expect(publishedEvents).toHaveLength(1);
    expect(publishedEvents[0]?.type).toBe(DomainEventTypes.COACHING_CHECK_COMPLETED);
    expect(publishedEvents[0]?.payload.abstained).toBe(true);
  });
});
