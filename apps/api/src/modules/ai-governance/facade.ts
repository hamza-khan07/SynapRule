import { ModelTier, type AiUsageLogDto, type DocumentFormat } from '@synaprule/shared';
import type {
  AiServiceClient,
  EmbedMode,
  EmbedResponse,
  ParseResponse,
  RetrieveCandidateInput,
  RetrieveResponse,
} from './ai-service.client.js';
import type { BudgetCheckResult, CostGovernor, RecordAiUsageInput } from './cost-governor.js';
import type {
  PIIShield,
  PiiMaskObjectResult,
  PiiMaskOptions,
  PiiMaskTextResult,
  PiiTokenMap,
} from './pii-shield.js';

export interface AIGovernanceFacadeDeps {
  piiShield: PIIShield;
  costGovernor: CostGovernor;
  aiServiceClient: AiServiceClient;
}

export interface GovernedEmbedInput {
  tenantId: string;
  texts: string[];
  mode: EmbedMode;
  knownNames?: readonly string[];
}

export interface GovernedParseInput {
  tenantId: string;
  fileName: string;
  format: DocumentFormat;
  buffer: Buffer;
}

export interface GovernedRetrieveInput {
  tenantId: string;
  query: string;
  candidates: RetrieveCandidateInput[];
  topK?: number;
  scoreThreshold?: number | null;
  knownNames?: readonly string[];
}

export interface GovernedRetrieveResult extends RetrieveResponse {
  maskedQuery: string;
}

/**
 * Mandatory AI Governance facade (`SRDS 5.1`, `ADR-002`):
 * `PIIShield.mask -> CostGovernor.check -> (ModelRouter -> LLMProvider -> Validator -> Scorer) -> PIIShield.unmask -> usage log`.
 * No core module may call `services/ai` or LLM adapters directly.
 */
export class AIGovernanceFacade {
  constructor(private readonly deps: AIGovernanceFacadeDeps) {}

  public maskText(text: string, options?: PiiMaskOptions): PiiMaskTextResult {
    return this.deps.piiShield.maskText(text, options);
  }

  public unmaskText(maskedText: string, tokenMap: Readonly<PiiTokenMap>): string {
    return this.deps.piiShield.unmaskText(maskedText, tokenMap);
  }

  public maskObject<T>(value: T, options?: PiiMaskOptions): PiiMaskObjectResult<T> {
    return this.deps.piiShield.maskObject(value, options);
  }

  public unmaskObject<T>(value: T, tokenMap: Readonly<PiiTokenMap>): T {
    return this.deps.piiShield.unmaskObject(value, tokenMap);
  }

  public checkBudget(tenantId: string, estimatedCostUsd = 0): Promise<BudgetCheckResult> {
    return this.deps.costGovernor.checkBudget(tenantId, estimatedCostUsd);
  }

  public assertBudget(tenantId: string, estimatedCostUsd = 0): Promise<BudgetCheckResult> {
    return this.deps.costGovernor.assertBudget(tenantId, estimatedCostUsd);
  }

  public recordUsage(input: RecordAiUsageInput): Promise<AiUsageLogDto> {
    return this.deps.costGovernor.recordUsage(input);
  }

  /**
   * Masks PII in texts, checks budget ceiling, calls `services/ai` `/embed`, and logs usage.
   */
  public async embedTexts(input: GovernedEmbedInput): Promise<EmbedResponse> {
    await this.deps.costGovernor.assertBudget(input.tenantId, 0);

    const maskedTexts = input.texts.map(
      (text) => this.deps.piiShield.maskText(text, { knownNames: input.knownNames }).maskedText,
    );

    const startedAt = Date.now();
    const response = await this.deps.aiServiceClient.embed({
      tenantId: input.tenantId,
      texts: maskedTexts,
      mode: input.mode,
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);

    await this.deps.costGovernor.recordUsage({
      tenantId: input.tenantId,
      modelTier: ModelTier.LOCAL,
      provider: null,
      modelName: response.model,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      latencyMs,
    });

    return response;
  }

  /**
   * Checks budget ceiling, calls `services/ai` `/parse` with multipart file upload, and logs usage.
   */
  public async parseDocument(input: GovernedParseInput): Promise<ParseResponse> {
    await this.deps.costGovernor.assertBudget(input.tenantId, 0);

    const startedAt = Date.now();
    const response = await this.deps.aiServiceClient.parse(input);
    const latencyMs = Math.max(0, Date.now() - startedAt);

    await this.deps.costGovernor.recordUsage({
      tenantId: input.tenantId,
      modelTier: ModelTier.LOCAL,
      provider: null,
      modelName: 'services-ai-parser',
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      latencyMs,
    });

    return response;
  }

  /**
   * Masks PII in query, checks budget ceiling, calls `services/ai` `/retrieve`,
   * logs usage, and restores any tokens in the returned payload.
   */
  public async retrieveClauses(input: GovernedRetrieveInput): Promise<GovernedRetrieveResult> {
    await this.deps.costGovernor.assertBudget(input.tenantId, 0);

    const { maskedText, tokenMap } = this.deps.piiShield.maskText(input.query, {
      knownNames: input.knownNames,
    });

    const startedAt = Date.now();
    const response = await this.deps.aiServiceClient.retrieve({
      tenantId: input.tenantId,
      query: maskedText,
      candidates: input.candidates,
      topK: input.topK,
      scoreThreshold: input.scoreThreshold,
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);

    await this.deps.costGovernor.recordUsage({
      tenantId: input.tenantId,
      modelTier: ModelTier.LOCAL,
      provider: null,
      modelName: response.model,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      latencyMs,
    });

    return {
      ...response,
      results: this.deps.piiShield.unmaskObject(response.results, tokenMap),
      maskedQuery: maskedText,
    };
  }

  // TODO(FR-4.1, FR-4.3, FR-4.5..4.7): Add governed LLM completion via ModelRouter,
  // DeterministicValidator, and ConfidenceScorer.
}
