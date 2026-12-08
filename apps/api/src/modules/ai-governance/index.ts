import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { AiGovernanceController } from './controller.js';
import { createAiGovernanceRouter } from './routes.js';
import { CloudLLMAdapter, type CloudLLMAdapterOptions } from './adapters/cloud-llm.adapter.js';
import type {
  LLMProvider,
  LlmCompletionRequest,
  LlmCompletionResponse,
  LlmMessage,
  LlmRoutableTier,
} from './adapters/llm-provider.js';
import { OllamaLLMAdapter, type OllamaLLMAdapterOptions } from './adapters/ollama.adapter.js';
import {
  AiServiceClient,
  type EmbedMode,
  type EmbedResponse,
  type ParseResponse,
  type ParsedClause,
  type RetrieveCandidateInput,
  type RetrieveResponse,
  type RetrievedClause,
} from './ai-service.client.js';
import {
  ConfidenceScorer,
  type ConfidenceScoreInput,
  type ConfidenceScoreResult,
  type GroundingMetrics,
  type SampledAnswerSignature,
} from './confidence-scorer.js';
import {
  CostGovernor,
  PrismaCostGovernorRepository,
  type BudgetCheckResult,
  type CostGovernorRepository,
  type RecordAiUsageInput,
  type TenantBudgetLimits,
  type TenantGovernanceConfig,
  type TenantSpendSummary,
} from './cost-governor.js';
import {
  DeterministicValidator,
  type AiDraftFlag,
  type AiDraftSuggestion,
  type DeterministicConstraint,
  type EvaluatedRuleSignal,
  type ReconcileInput,
  type ReconcileResult,
  type ReconciledFlag,
  type RuleAgreementStatus,
  type ValidationConflict,
} from './deterministic-validator.js';
import {
  AIGovernanceFacade,
  type GovernedCompletionClause,
  type GovernedCompletionInput,
  type GovernedCompletionResult,
  type GovernedEmbedInput,
  type GovernedParseInput,
  type GovernedRetrieveInput,
  type GovernedRetrieveResult,
} from './facade.js';
import {
  ModelRouter,
  type ModelAttemptRecord,
  type ModelRouteInput,
  type ModelRouteResult,
} from './model-router.js';
import {
  PIIShield,
  isValidLuhn,
  type PiiEntityType,
  type PiiMaskObjectResult,
  type PiiMaskOptions,
  type PiiMaskTextResult,
  type PiiTokenMap,
} from './pii-shield.js';

// Note: AiServiceClient is intentionally NOT re-exported from index.ts so all calls to
// services/ai must go through AIGovernanceFacade (AGENTS.md modular monolith boundary).
export {
  AIGovernanceFacade,
  CloudLLMAdapter,
  ConfidenceScorer,
  CostGovernor,
  DeterministicValidator,
  ModelRouter,
  OllamaLLMAdapter,
  PIIShield,
  PrismaCostGovernorRepository,
  isValidLuhn,
  type AiDraftFlag,
  type AiDraftSuggestion,
  type BudgetCheckResult,
  type CloudLLMAdapterOptions,
  type ConfidenceScoreInput,
  type ConfidenceScoreResult,
  type CostGovernorRepository,
  type DeterministicConstraint,
  type EmbedMode,
  type EmbedResponse,
  type EvaluatedRuleSignal,
  type GovernedCompletionClause,
  type GovernedCompletionInput,
  type GovernedCompletionResult,
  type GovernedEmbedInput,
  type GovernedParseInput,
  type GovernedRetrieveInput,
  type GovernedRetrieveResult,
  type GroundingMetrics,
  type LLMProvider,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type LlmMessage,
  type LlmRoutableTier,
  type ModelAttemptRecord,
  type ModelRouteInput,
  type ModelRouteResult,
  type OllamaLLMAdapterOptions,
  type ParseResponse,
  type ParsedClause,
  type PiiEntityType,
  type PiiMaskObjectResult,
  type PiiMaskOptions,
  type PiiMaskTextResult,
  type PiiTokenMap,
  type ReconcileInput,
  type ReconcileResult,
  type ReconciledFlag,
  type RecordAiUsageInput,
  type RetrieveCandidateInput,
  type RetrieveResponse,
  type RetrievedClause,
  type RuleAgreementStatus,
  type SampledAnswerSignature,
  type TenantBudgetLimits,
  type TenantGovernanceConfig,
  type TenantSpendSummary,
  type ValidationConflict,
};

export interface CreateAIGovernanceModuleOptions {
  prisma?: PrismaClient;
  costGovernorRepository?: CostGovernorRepository;
  aiServiceBaseUrl: string;
  aiServiceTimeoutMs?: number;
  cloudLlm?: Omit<CloudLLMAdapterOptions, 'fetchImpl'>;
  ollamaLlm?: Omit<OllamaLLMAdapterOptions, 'fetchImpl'>;
  cloudProvider?: LLMProvider;
  ollamaProvider?: LLMProvider;
  smallSelfConfidenceThreshold?: number;
  eventBus?: DomainEventBusPort;
  auth?: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  fetchImpl?: typeof fetch;
  dbOptions?: TenantDbOptions;
  now?: () => Date;
}

export interface AIGovernanceModule {
  facade: AIGovernanceFacade;
  piiShield: PIIShield;
  costGovernor: CostGovernor;
  modelRouter: ModelRouter;
  deterministicValidator: DeterministicValidator;
  confidenceScorer: ConfidenceScorer;
  governanceRouter?: Router;
}

/**
 * Public entrypoint for the `ai-governance` module (modular monolith boundary).
 */
export function createAIGovernanceModule(
  options: CreateAIGovernanceModuleOptions,
): AIGovernanceModule {
  let repository = options.costGovernorRepository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createAIGovernanceModule requires either prisma or costGovernorRepository');
    }
    repository = new PrismaCostGovernorRepository(options.prisma, options.dbOptions);
  }

  const piiShield = new PIIShield();
  const costGovernor = new CostGovernor({
    repository,
    now: options.now,
  });
  const aiServiceClient = new AiServiceClient({
    baseUrl: options.aiServiceBaseUrl,
    timeoutMs: options.aiServiceTimeoutMs,
    fetchImpl: options.fetchImpl,
  });

  const cloudProvider =
    options.cloudProvider ??
    (options.cloudLlm
      ? new CloudLLMAdapter({
          ...options.cloudLlm,
          fetchImpl: options.fetchImpl,
        })
      : undefined);

  const ollamaProvider =
    options.ollamaProvider ??
    (options.ollamaLlm
      ? new OllamaLLMAdapter({
          ...options.ollamaLlm,
          fetchImpl: options.fetchImpl,
        })
      : undefined);

  const modelRouter = new ModelRouter({
    cloudProvider,
    ollamaProvider,
    smallSelfConfidenceThreshold: options.smallSelfConfidenceThreshold,
  });
  const deterministicValidator = new DeterministicValidator();
  const confidenceScorer = new ConfidenceScorer();

  const facade = new AIGovernanceFacade({
    piiShield,
    costGovernor,
    aiServiceClient,
    modelRouter,
    deterministicValidator,
    confidenceScorer,
    eventBus: options.eventBus,
  });

  const governanceRouter = options.auth
    ? createAiGovernanceRouter(
        new AiGovernanceController(costGovernor, options.eventBus),
        options.auth,
      )
    : undefined;

  return {
    facade,
    piiShield,
    costGovernor,
    modelRouter,
    deterministicValidator,
    confidenceScorer,
    ...(governanceRouter ? { governanceRouter } : {}),
  };
}
