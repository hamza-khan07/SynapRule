import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { DocumentFormat, LlmProviderType, ModelTier, type AiUsageLogDto } from '@synaprule/shared';
import * as aiGovernancePublic from '../../src/modules/ai-governance/index.js';
import {
  CostGovernor,
  PIIShield,
  createAIGovernanceModule,
  type CostGovernorRepository,
  type RecordAiUsageInput,
  type TenantBudgetLimits,
} from '../../src/modules/ai-governance/index.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const CLAUSE_ID = '33333333-3333-4333-8333-333333333333';

class InMemoryCostGovernorRepository implements CostGovernorRepository {
  public limits: TenantBudgetLimits;
  public readonly logs: Array<AiUsageLogDto & { createdAtDate: Date }> = [];

  constructor(limits: TenantBudgetLimits = { budgetDailyUsd: 5, budgetMonthlyUsd: 50 }) {
    this.limits = limits;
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
      limits: this.limits,
      spend: { dailySpentUsd, monthlySpentUsd },
    };
  }

  public async insertUsageLog(input: RecordAiUsageInput): Promise<AiUsageLogDto> {
    const now = new Date();
    const record: AiUsageLogDto & { createdAtDate: Date } = {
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
    this.logs.push(record);
    return {
      id: record.id,
      tenantId: record.tenantId,
      modelTier: record.modelTier,
      provider: record.provider,
      modelName: record.modelName,
      promptTokens: record.promptTokens,
      completionTokens: record.completionTokens,
      costUsd: record.costUsd,
      latencyMs: record.latencyMs,
      createdAt: record.createdAt,
    };
  }
}

describe('PIIShield reversible tokenization (synthetic data)', () => {
  it('masks and restores CNIC, PK phone, PK IBAN, Luhn-valid cards, and person names', () => {
    const shield = new PIIShield();
    const rawText =
      'Applicant Bilal Tariq (CNIC 12345-1234567-1, phone +923001234567, alt 0321-7654321) ' +
      'paid via IBAN PK36SCBL0000001123456702 and card 4111-1111-1111-1111. ' +
      'Ref 4111-1111-1111-1112 is non-Luhn. Reviewed with Mr. Kamran Siddiqui and Bilal Tariq.';

    const { maskedText, tokenMap } = shield.maskText(rawText, {
      knownNames: ['Bilal Tariq'],
    });

    expect(maskedText).not.toContain('12345-1234567-1');
    expect(maskedText).not.toContain('+923001234567');
    expect(maskedText).not.toContain('0321-7654321');
    expect(maskedText).not.toContain('PK36SCBL0000001123456702');
    expect(maskedText).not.toContain('4111-1111-1111-1111');
    expect(maskedText).not.toContain('Bilal Tariq');
    expect(maskedText).not.toContain('Mr. Kamran Siddiqui');

    // Non-Luhn 16-digit reference must remain untouched
    expect(maskedText).toContain('4111-1111-1111-1112');

    // Repeated name reuses the same token
    expect(maskedText.match(/<<PII_NAME_1>>/g)).toHaveLength(2);

    const restored = shield.unmaskText(maskedText, tokenMap);
    expect(restored).toBe(rawText);
  });

  it('masks and restores nested objects and arrays', () => {
    const shield = new PIIShield();
    const input = {
      customerName: 'Ayesha Synthetic',
      cnic: '98765-7654321-9',
      notes: ['Call +923331112233', 'IBAN PK11HABB0000000012345678'],
    };

    const { maskedValue, tokenMap } = shield.maskObject(input, {
      knownNames: ['Ayesha Synthetic'],
    });

    expect(maskedValue.customerName).toMatch(/^<<PII_NAME_\d+>>$/);
    expect(maskedValue.cnic).toMatch(/^<<PII_CNIC_\d+>>$/);
    expect(maskedValue.notes[0]).toContain('<<PII_PHONE_');
    expect(maskedValue.notes[1]).toContain('<<PII_IBAN_');

    expect(shield.unmaskObject(maskedValue, tokenMap)).toEqual(input);
  });
});

describe('CostGovernor tenant daily/monthly ceilings & ai_usage_log', () => {
  it('tracks usage logs and blocks requests exceeding daily or monthly ceilings', async () => {
    const repo = new InMemoryCostGovernorRepository({
      budgetDailyUsd: 2.0,
      budgetMonthlyUsd: 3.5,
    });
    const now = new Date('2026-12-06T12:00:00.000Z');
    const governor = new CostGovernor({ repository: repo, now: () => now });

    await governor.recordUsage({
      tenantId: TENANT_ID,
      modelTier: ModelTier.SMALL,
      provider: LlmProviderType.CLOUD,
      modelName: 'gpt-4o-mini',
      promptTokens: 1000,
      completionTokens: 200,
      costUsd: 1.5,
      latencyMs: 320,
    });

    const okCheck = await governor.checkBudget(TENANT_ID, 0.4);
    expect(okCheck.allowed).toBe(true);
    expect(okCheck.dailyRemainingUsd).toBe(0.5);

    const dailyExceedCheck = await governor.checkBudget(TENANT_ID, 0.6);
    expect(dailyExceedCheck.allowed).toBe(false);
    expect(dailyExceedCheck.reason).toBe('DAILY_CEILING_EXCEEDED');

    await expect(governor.assertBudget(TENANT_ID, 0.6)).rejects.toMatchObject({
      statusCode: 429,
      code: 'DAILY_CEILING_EXCEEDED',
    });

    // Previous day spend pushes monthly total near monthly limit while daily spend is 0
    repo.logs.push({
      id: crypto.randomUUID(),
      tenantId: TENANT_ID,
      modelTier: ModelTier.LARGE,
      provider: LlmProviderType.CLOUD,
      modelName: 'gpt-4o',
      promptTokens: 2000,
      completionTokens: 500,
      costUsd: 1.8,
      latencyMs: 650,
      createdAt: '2026-12-03T10:00:00.000Z',
      createdAtDate: new Date('2026-12-03T10:00:00.000Z'),
    });

    const monthlyExceedCheck = await governor.checkBudget(TENANT_ID, 0.3);
    expect(monthlyExceedCheck.allowed).toBe(false);
    expect(monthlyExceedCheck.reason).toBe('MONTHLY_CEILING_EXCEEDED');
  });
});

describe('AIGovernanceFacade and internal AiServiceClient', () => {
  it('does not export AiServiceClient directly from ai-governance index.ts', () => {
    expect('AiServiceClient' in aiGovernancePublic).toBe(false);
  });

  it('masks PII before calling /embed and /retrieve, normalizes /parse, and writes ai_usage_log', async () => {
    const repo = new InMemoryCostGovernorRepository();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith('/embed')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        expect(body.input_type).toBe('query');
        expect((body.texts as string[])[0]).not.toContain('12345-1234567-1');
        return new Response(
          JSON.stringify({
            model: 'intfloat/multilingual-e5-small',
            dimension: 384,
            count: 1,
            embeddings: [Array.from({ length: 384 }, () => 0.01)],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/parse')) {
        expect(init?.body).toBeInstanceOf(FormData);
        const uploaded = (init?.body as FormData).get('file');
        expect(uploaded).toBeInstanceOf(Blob);
        return new Response(
          JSON.stringify({
            filename: 'aml.pdf',
            content_type: 'pdf',
            page_count: 2,
            clause_count: 1,
            clauses: [
              {
                section_no: '4.1',
                heading: 'Customer Identification',
                body: 'Verify CNIC for cash deposits above PKR 2,000,000.',
                order: 1,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/retrieve')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        expect(String(body.query)).not.toContain('12345-1234567-1');
        expect(String(body.query)).toContain('<<PII_CNIC_1>>');
        expect(Array.isArray(body.candidates)).toBe(true);
        return new Response(
          JSON.stringify({
            query: String(body.query),
            results: [
              {
                clause_id: CLAUSE_ID,
                section_no: '4.1',
                heading: 'Customer Identification',
                body: 'Verify <<PII_CNIC_1>> before onboarding.',
                score: 0.92,
                rrf_score: 0.032,
                keyword_rank: 1,
                vector_rank: 1,
                rank: 1,
              },
            ],
            count: 1,
            top_k: 3,
            in_scope: true,
            best_score: 0.92,
            threshold: 0.35,
            model: 'intfloat/multilingual-e5-small',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('Not found', { status: 404 });
    });

    const { facade } = createAIGovernanceModule({
      costGovernorRepository: repo,
      aiServiceBaseUrl: 'http://ai.internal:8000',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const embedRes = await facade.embedTexts({
      tenantId: TENANT_ID,
      texts: ['Verify CNIC 12345-1234567-1'],
      mode: 'query',
    });
    expect(embedRes.dimension).toBe(384);
    expect(embedRes.count).toBe(1);

    const parseRes = await facade.parseDocument({
      tenantId: TENANT_ID,
      fileName: 'aml.pdf',
      format: DocumentFormat.PDF,
      buffer: Buffer.from('%PDF-1.4 sample policy'),
    });
    expect(parseRes.pageCount).toBe(2);
    expect(parseRes.clauses[0]).toMatchObject({
      sectionNo: '4.1',
      orderIndex: 1,
    });

    const retrieveRes = await facade.retrieveClauses({
      tenantId: TENANT_ID,
      query: 'Check CNIC 12345-1234567-1 requirement',
      candidates: [
        {
          clauseId: CLAUSE_ID,
          sectionNo: '4.1',
          heading: 'Customer Identification',
          body: 'Verify <<PII_CNIC_1>> before onboarding.',
          keywordRank: 1,
          vectorRank: 1,
        },
      ],
      topK: 3,
    });
    expect(retrieveRes.maskedQuery).toContain('<<PII_CNIC_1>>');
    expect(retrieveRes.inScope).toBe(true);
    expect(retrieveRes.results[0]?.body).toBe('Verify 12345-1234567-1 before onboarding.');

    expect(repo.logs).toHaveLength(3);
  });

  it('throws 503 ServiceUnavailableError when services/ai fails or returns invalid data', async () => {
    const repo = new InMemoryCostGovernorRepository();
    const failingFetch = vi.fn(async () => new Response('Internal error', { status: 500 }));

    const { facade } = createAIGovernanceModule({
      costGovernorRepository: repo,
      aiServiceBaseUrl: 'http://ai.internal:8000',
      fetchImpl: failingFetch as unknown as typeof fetch,
    });

    await expect(
      facade.embedTexts({
        tenantId: TENANT_ID,
        texts: ['policy query'],
        mode: 'query',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'AI_SERVICE_ERROR',
    });
  });
});
