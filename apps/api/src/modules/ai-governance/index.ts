import type { PrismaClient } from '@prisma/client';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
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
  CostGovernor,
  PrismaCostGovernorRepository,
  type BudgetCheckResult,
  type CostGovernorRepository,
  type RecordAiUsageInput,
  type TenantBudgetLimits,
  type TenantSpendSummary,
} from './cost-governor.js';
import {
  AIGovernanceFacade,
  type GovernedEmbedInput,
  type GovernedParseInput,
  type GovernedRetrieveInput,
  type GovernedRetrieveResult,
} from './facade.js';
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
  CostGovernor,
  PIIShield,
  PrismaCostGovernorRepository,
  isValidLuhn,
  type BudgetCheckResult,
  type CostGovernorRepository,
  type EmbedMode,
  type EmbedResponse,
  type GovernedEmbedInput,
  type GovernedParseInput,
  type GovernedRetrieveInput,
  type GovernedRetrieveResult,
  type ParseResponse,
  type ParsedClause,
  type PiiEntityType,
  type PiiMaskObjectResult,
  type PiiMaskOptions,
  type PiiMaskTextResult,
  type PiiTokenMap,
  type RecordAiUsageInput,
  type RetrieveCandidateInput,
  type RetrieveResponse,
  type RetrievedClause,
  type TenantBudgetLimits,
  type TenantSpendSummary,
};

export interface CreateAIGovernanceModuleOptions {
  prisma?: PrismaClient;
  costGovernorRepository?: CostGovernorRepository;
  aiServiceBaseUrl: string;
  aiServiceTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  dbOptions?: TenantDbOptions;
  now?: () => Date;
}

export interface AIGovernanceModule {
  facade: AIGovernanceFacade;
  piiShield: PIIShield;
  costGovernor: CostGovernor;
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

  const facade = new AIGovernanceFacade({
    piiShield,
    costGovernor,
    aiServiceClient,
  });

  return {
    facade,
    piiShield,
    costGovernor,
  };
}
