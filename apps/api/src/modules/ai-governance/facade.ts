import {
  CheckStatus,
  DomainEventTypes,
  ModelTier,
  Severity,
  createDomainEvent,
  type AiUsageLogDto,
  type DocumentFormat,
  type DomainEventBusPort,
} from '@synaprule/shared';
import { ServiceUnavailableError } from '../../shared/errors/app-error.js';
import type { LlmMessage, LlmRoutableTier } from './adapters/llm-provider.js';
import type {
  AiServiceClient,
  EmbedMode,
  EmbedResponse,
  ParseResponse,
  RetrieveCandidateInput,
  RetrieveResponse,
} from './ai-service.client.js';
import type {
  ConfidenceScoreResult,
  ConfidenceScorer,
  GroundingMetrics,
  SampledAnswerSignature,
} from './confidence-scorer.js';
import type { BudgetCheckResult, CostGovernor, RecordAiUsageInput } from './cost-governor.js';
import type {
  AiDraftFlag,
  AiDraftSuggestion,
  DeterministicConstraint,
  DeterministicValidator,
  EvaluatedRuleSignal,
  ReconciledFlag,
  RuleAgreementStatus,
  ValidationConflict,
} from './deterministic-validator.js';
import type { ModelAttemptRecord, ModelRouteResult, ModelRouter } from './model-router.js';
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
  modelRouter?: ModelRouter;
  deterministicValidator?: DeterministicValidator;
  confidenceScorer?: ConfidenceScorer;
  eventBus?: DomainEventBusPort;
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

export interface GovernedCompletionClause {
  clauseId: string;
  score: number;
}

export interface GovernedCompletionInput {
  tenantId: string;
  actorUserId?: string | null;
  messages: LlmMessage[];
  knownNames?: readonly string[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  preferredTier?: LlmRoutableTier;
  estimatedCostUsd?: number;
  parseDraft?: (content: string) => AiDraftSuggestion;
  ruleSignals?: readonly EvaluatedRuleSignal[];
  constraints?: readonly DeterministicConstraint[];
  submissionFields?: Readonly<Record<string, unknown>>;
  citedClauses?: readonly GovernedCompletionClause[];
  validClauseIds?: ReadonlySet<string> | readonly string[];
  sampledAnswers?: readonly SampledAnswerSignature[];
  selfConsistencyRatio?: number;
  grounding?: GroundingMetrics;
  groundingRatio?: number;
  confidenceThresholdOverride?: number;
  auditContext?: {
    submissionId: string;
    checkId: string;
  };
}

export interface GovernedCompletionResult {
  content: string;
  maskedMessages: LlmMessage[];
  summary: string;
  suggestions: string[];
  flags: ReconciledFlag[];
  citedClauseIds: string[];
  effectiveStatus: Extract<CheckStatus, 'COMPLIANT' | 'FLAGGED' | 'ABSTAINED'>;
  abstained: boolean;
  confidence: ConfidenceScoreResult;
  ruleAgreement: RuleAgreementStatus;
  overrodeAiSuggestion: boolean;
  anyStatementRemoved: boolean;
  conflicts: ValidationConflict[];
  tierUsed: LlmRoutableTier;
  provider: string;
  modelName: string;
  fallbackUsed: boolean;
  escalatedToLarge: boolean;
  attempts: ModelAttemptRecord[];
  usageLogs: AiUsageLogDto[];
  redactedAuditPayload: Record<string, unknown>;
}

const VALID_SEVERITIES = new Set<string>(Object.values(Severity));

function defaultParseDraft(content: string): AiDraftSuggestion {
  const trimmed = content.trim();
  if (!trimmed.startsWith('{')) {
    return {
      summary: content,
      suggestions: [content],
      flags: [],
      citedClauseIds: [],
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      summary?: unknown;
      compliantClaim?: unknown;
      suggestions?: unknown;
      flags?: unknown;
      citedClauseIds?: unknown;
    };

    const flags: AiDraftFlag[] = Array.isArray(parsed.flags)
      ? parsed.flags
          .filter(
            (item): item is Record<string, unknown> => typeof item === 'object' && item !== null,
          )
          .map((item) => ({
            ruleId: typeof item.ruleId === 'string' ? item.ruleId : null,
            fieldName: typeof item.fieldName === 'string' ? item.fieldName : null,
            severity:
              typeof item.severity === 'string' && VALID_SEVERITIES.has(item.severity)
                ? (item.severity as Severity)
                : Severity.MEDIUM,
            reason:
              typeof item.reason === 'string' && item.reason.trim()
                ? item.reason
                : 'AI policy guidance flag',
            citedClauseIds: Array.isArray(item.citedClauseIds)
              ? item.citedClauseIds.filter((c): c is string => typeof c === 'string')
              : [],
          }))
      : [];

    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions.filter((s): s is string => typeof s === 'string')
      : [];

    const citedClauseIds = Array.isArray(parsed.citedClauseIds)
      ? parsed.citedClauseIds.filter((c): c is string => typeof c === 'string')
      : [];

    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : content,
      ...(typeof parsed.compliantClaim === 'boolean'
        ? { compliantClaim: parsed.compliantClaim }
        : {}),
      suggestions,
      flags,
      citedClauseIds,
    };
  } catch {
    return {
      summary: content,
      suggestions: [content],
      flags: [],
      citedClauseIds: [],
    };
  }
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

  /**
   * Full 7-step governed LLM completion pipeline (`docs/ARCHITECTURE.md` §3):
   * 1. `PIIShield.mask` prompts/messages
   * 2. `CostGovernor.check` + tenant governance settings (`dataSovereign`, `confidenceThreshold`, `providerOrder`)
   * 3. `ModelRouter` (Cloud + Ollama with fallback / budget fallback / `SMALL -> LARGE` escalation)
   * 4. `DeterministicValidator` (rules always win + regex/required/threshold checks + citation filter)
   * 5. `ConfidenceScorer` per SRDS Algorithm 2 + abstention gate (`score < threshold`)
   * 6. `PIIShield.unmask` restored output
   * 7. Write `ai_usage_log` + build redacted audit payload / optional `COACHING_CHECK_COMPLETED` event
   */
  public async runGovernedCompletion(
    input: GovernedCompletionInput,
  ): Promise<GovernedCompletionResult> {
    if (
      !this.deps.modelRouter ||
      !this.deps.deterministicValidator ||
      !this.deps.confidenceScorer
    ) {
      throw new ServiceUnavailableError(
        'AIGovernanceFacade completion pipeline components are not initialized',
        'AI_PIPELINE_NOT_CONFIGURED',
      );
    }

    // 1. PIIShield.mask over all outgoing messages
    const { maskedValue: maskedMessages, tokenMap } = this.deps.piiShield.maskObject(
      input.messages,
      { knownNames: input.knownNames },
    );

    // 2. CostGovernor check + tenant governance settings
    const govConfig = await this.deps.costGovernor.getGovernanceConfig(input.tenantId);
    const budgetCheck = await this.deps.costGovernor.checkBudget(
      input.tenantId,
      input.estimatedCostUsd ?? 0,
    );

    if (!budgetCheck.allowed && govConfig.dataSovereign) {
      await this.deps.costGovernor.assertBudget(input.tenantId, input.estimatedCostUsd ?? 0);
    }

    // 3. ModelRouter strategy (if paid budget exhausted and !dataSovereign, try local Ollama fallback)
    let routeResult: ModelRouteResult;
    try {
      routeResult = await this.deps.modelRouter.routeAndComplete({
        tenantId: input.tenantId,
        messages: maskedMessages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        jsonMode: input.jsonMode,
        preferredTier: input.preferredTier,
        dataSovereign: govConfig.dataSovereign,
        providerOrder: govConfig.providerOrder,
        budgetAllowsCloud: budgetCheck.allowed,
      });
    } catch (err) {
      if (!budgetCheck.allowed) {
        await this.deps.costGovernor.assertBudget(input.tenantId, input.estimatedCostUsd ?? 0);
      }
      throw err;
    }

    // 4. DeterministicValidator (rules always win + citation grounding verification)
    const draft = (input.parseDraft ?? defaultParseDraft)(routeResult.response.content);
    const validClauseIds =
      input.validClauseIds ??
      (input.citedClauses ? input.citedClauses.map((clause) => clause.clauseId) : undefined);

    const reconciled = this.deps.deterministicValidator.reconcile({
      draft,
      ruleSignals: input.ruleSignals,
      constraints: input.constraints,
      submissionFields: input.submissionFields,
      validClauseIds,
    });

    // 5. ConfidenceScorer (SRDS Algorithm 2) + abstention check below tenant threshold
    const citedScoreMap = new Map(
      (input.citedClauses ?? []).map((clause) => [clause.clauseId, clause.score]),
    );
    const citedClauseScores = reconciled.citedClauseIds
      .map((clauseId) => citedScoreMap.get(clauseId))
      .filter((score): score is number => typeof score === 'number');

    const fallbackScores =
      citedClauseScores.length > 0
        ? citedClauseScores
        : (input.citedClauses ?? []).map((clause) => clause.score);

    const groundingRatio =
      input.groundingRatio ??
      (input.grounding
        ? undefined
        : reconciled.citedClauseIds.length > 0
          ? 1
          : input.ruleSignals && input.ruleSignals.length > 0
            ? 1
            : 0);

    const threshold = input.confidenceThresholdOverride ?? govConfig.confidenceThreshold;
    const confidence = this.deps.confidenceScorer.score({
      citedClauseScores: fallbackScores,
      ruleAgreement: reconciled.ruleAgreement,
      sampledAnswers: input.sampledAnswers,
      selfConsistencyRatio: input.selfConsistencyRatio,
      grounding: input.grounding,
      groundingRatio,
      anyStatementRemoved: reconciled.anyStatementRemoved,
      confidenceThreshold: threshold,
    });

    const effectiveStatus = confidence.abstained
      ? CheckStatus.ABSTAINED
      : reconciled.effectiveStatus;

    // 6. PIIShield.unmask restored content & reconciled structures
    const unmaskedContent = this.deps.piiShield.unmaskText(routeResult.response.content, tokenMap);
    const unmaskedSummary = this.deps.piiShield.unmaskText(reconciled.summary, tokenMap);
    const unmaskedSuggestions = this.deps.piiShield.unmaskObject(reconciled.suggestions, tokenMap);
    const unmaskedFlags = this.deps.piiShield.unmaskObject(reconciled.flags, tokenMap);

    // 7. Write ai_usage_log entries + redacted audit metadata
    const usageLogs: AiUsageLogDto[] = [];
    for (const attempt of routeResult.attempts) {
      if (!attempt.success && attempt.latencyMs === 0) {
        continue;
      }
      const log = await this.deps.costGovernor.recordUsage({
        tenantId: input.tenantId,
        modelTier: attempt.tier,
        provider: attempt.provider,
        modelName: attempt.modelName,
        promptTokens: attempt.promptTokens,
        completionTokens: attempt.completionTokens,
        costUsd: attempt.costUsd,
        latencyMs: attempt.latencyMs,
      });
      usageLogs.push(log);
    }

    const redactedAuditPayload = this.deps.piiShield.maskObject(
      {
        tierUsed: routeResult.tierUsed,
        provider: routeResult.response.provider,
        modelName: routeResult.response.modelName,
        fallbackUsed: routeResult.fallbackUsed,
        escalatedToLarge: routeResult.escalatedToLarge,
        effectiveStatus,
        abstained: confidence.abstained,
        confidenceScore: confidence.score,
        threshold: confidence.threshold,
        ruleAgreement: reconciled.ruleAgreement,
        overrodeAiSuggestion: reconciled.overrodeAiSuggestion,
        anyStatementRemoved: reconciled.anyStatementRemoved,
        flagCount: unmaskedFlags.length,
        citedClauseIds: reconciled.citedClauseIds,
        summary: unmaskedSummary,
      },
      { knownNames: input.knownNames },
    ).maskedValue;

    if (this.deps.eventBus && input.auditContext) {
      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.COACHING_CHECK_COMPLETED,
          tenantId: input.tenantId,
          actorUserId: input.actorUserId ?? null,
          payload: {
            submissionId: input.auditContext.submissionId,
            checkId: input.auditContext.checkId,
            checkStatus: effectiveStatus,
            tierUsed: routeResult.tierUsed,
            confidence: confidence.score,
            abstained: confidence.abstained,
            flagCount: unmaskedFlags.length,
          },
        }),
      );
    }

    return {
      content: unmaskedContent,
      maskedMessages,
      summary: unmaskedSummary,
      suggestions: unmaskedSuggestions,
      flags: unmaskedFlags,
      citedClauseIds: reconciled.citedClauseIds,
      effectiveStatus,
      abstained: confidence.abstained,
      confidence,
      ruleAgreement: reconciled.ruleAgreement,
      overrodeAiSuggestion: reconciled.overrodeAiSuggestion,
      anyStatementRemoved: reconciled.anyStatementRemoved,
      conflicts: reconciled.conflicts,
      tierUsed: routeResult.tierUsed,
      provider: routeResult.response.provider,
      modelName: routeResult.response.modelName,
      fallbackUsed: routeResult.fallbackUsed,
      escalatedToLarge: routeResult.escalatedToLarge,
      attempts: routeResult.attempts,
      usageLogs,
      redactedAuditPayload,
    };
  }
}
