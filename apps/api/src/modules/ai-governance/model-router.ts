import { LlmProviderType, ModelTier } from '@synaprule/shared';
import { ServiceUnavailableError } from '../../shared/errors/app-error.js';
import type {
  LLMProvider,
  LlmCompletionRequest,
  LlmCompletionResponse,
  LlmMessage,
  LlmRoutableTier,
} from './adapters/llm-provider.js';

export interface ModelRouterOptions {
  cloudProvider?: LLMProvider;
  ollamaProvider?: LLMProvider;
  /** SRDS Algorithm 1 line 12 threshold (default 0.7). */
  smallSelfConfidenceThreshold?: number;
}

export interface ModelRouteInput {
  tenantId: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  preferredTier?: LlmRoutableTier;
  dataSovereign: boolean;
  providerOrder?: readonly LlmProviderType[];
  /** Whether tenant budget allows paid Cloud/Large LLM calls; when false, routes locally (`FR-4.3`). */
  budgetAllowsCloud: boolean;
}

export interface ModelAttemptRecord {
  provider: LlmProviderType;
  modelName: string;
  tier: LlmRoutableTier;
  success: boolean;
  fallbackFrom?: LlmProviderType;
  escalatedFrom?: LlmRoutableTier;
  error?: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface ModelRouteResult {
  response: LlmCompletionResponse;
  tierUsed: LlmRoutableTier;
  fallbackUsed: boolean;
  escalatedToLarge: boolean;
  attempts: ModelAttemptRecord[];
}

const DEFAULT_PROVIDER_ORDER: readonly LlmProviderType[] = [
  LlmProviderType.OLLAMA,
  LlmProviderType.CLOUD,
];

function uniqueProviders(order: readonly LlmProviderType[]): LlmProviderType[] {
  const seen = new Set<LlmProviderType>();
  const out: LlmProviderType[] = [];
  for (const p of order) {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

/**
 * Strategy router across Cloud and Ollama `LLMProvider` adapters (`FR-4.1`, `FR-4.3`, `FR-4.4`, SRDS Table 5.7).
 * - Enforces `dataSovereign` (local Ollama only; never sends prompts or falls back to Cloud).
 * - Falls back to local Ollama when paid Cloud budget is exhausted (`FR-4.3`).
 * - Falls back to the secondary configured provider when the primary fails (`FR-4.3`).
 * - Escalates `SMALL` / `LOCAL` responses with `selfConfidence < 0.7` to `LARGE` Cloud when allowed (Algorithm 1 line 12-13).
 */
export class ModelRouter {
  private readonly smallSelfConfidenceThreshold: number;

  constructor(private readonly options: ModelRouterOptions) {
    this.smallSelfConfidenceThreshold = options.smallSelfConfidenceThreshold ?? 0.7;
  }

  public async routeAndComplete(input: ModelRouteInput): Promise<ModelRouteResult> {
    const orderedTypes = this.resolveCandidateProviders(input);
    if (orderedTypes.length === 0) {
      throw new ServiceUnavailableError(
        input.dataSovereign
          ? 'No local LLM provider is available for data-sovereign execution'
          : 'No eligible LLM provider is available or configured',
        'LLM_PROVIDER_UNAVAILABLE',
      );
    }

    const attempts: ModelAttemptRecord[] = [];
    let primaryResponse: LlmCompletionResponse | null = null;
    let tierUsed: LlmRoutableTier = input.preferredTier ?? ModelTier.SMALL;
    let firstFailedProvider: LlmProviderType | undefined;

    for (let idx = 0; idx < orderedTypes.length; idx += 1) {
      const providerType = orderedTypes[idx]!;
      const provider = this.getProvider(providerType);
      if (!provider || !provider.isAvailable()) {
        attempts.push({
          provider: providerType,
          modelName: provider?.modelName ?? 'unconfigured',
          tier: providerType === LlmProviderType.OLLAMA ? ModelTier.LOCAL : tierUsed,
          success: false,
          ...(firstFailedProvider ? { fallbackFrom: firstFailedProvider } : {}),
          error: `${providerType} provider is unavailable`,
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          latencyMs: 0,
        });
        if (!firstFailedProvider) {
          firstFailedProvider = providerType;
        }
        continue;
      }

      const effectiveTier: LlmRoutableTier =
        providerType === LlmProviderType.OLLAMA
          ? ModelTier.LOCAL
          : input.preferredTier === ModelTier.LARGE
            ? ModelTier.LARGE
            : ModelTier.SMALL;

      const req: LlmCompletionRequest = {
        tenantId: input.tenantId,
        tier: effectiveTier,
        messages: input.messages,
        temperature: input.temperature,
        maxTokens: input.maxTokens,
        jsonMode: input.jsonMode,
      };

      try {
        const res = await provider.complete(req);
        attempts.push({
          provider: res.provider,
          modelName: res.modelName,
          tier: effectiveTier,
          success: true,
          ...(firstFailedProvider ? { fallbackFrom: firstFailedProvider } : {}),
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          costUsd: res.costUsd,
          latencyMs: res.latencyMs,
        });
        primaryResponse = res;
        tierUsed = effectiveTier;
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'LLM call failed';
        attempts.push({
          provider: providerType,
          modelName: provider.modelName,
          tier: effectiveTier,
          success: false,
          ...(firstFailedProvider ? { fallbackFrom: firstFailedProvider } : {}),
          error: message,
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          latencyMs: 0,
        });
        if (!firstFailedProvider) {
          firstFailedProvider = providerType;
        }
      }
    }

    if (!primaryResponse) {
      const lastError =
        attempts[attempts.length - 1]?.error ?? 'All configured LLM providers failed';
      throw new ServiceUnavailableError(lastError, 'LLM_PROVIDER_ERROR');
    }

    const fallbackUsed = firstFailedProvider !== undefined;

    // SRDS Algorithm 1 lines 12-13 & Table 5.7 R6:
    // If initial response came from LOCAL/SMALL and selfConfidence < 0.7 and LARGE Cloud is permitted, escalate.
    const canEscalateToLarge =
      !input.dataSovereign &&
      input.budgetAllowsCloud &&
      tierUsed !== ModelTier.LARGE &&
      primaryResponse.selfConfidence !== undefined &&
      primaryResponse.selfConfidence < this.smallSelfConfidenceThreshold &&
      Boolean(this.options.cloudProvider?.isAvailable());

    if (canEscalateToLarge && this.options.cloudProvider) {
      const priorTier = tierUsed;
      try {
        const largeRes = await this.options.cloudProvider.complete({
          tenantId: input.tenantId,
          tier: ModelTier.LARGE,
          messages: input.messages,
          temperature: input.temperature,
          maxTokens: input.maxTokens,
          jsonMode: input.jsonMode,
        });
        attempts.push({
          provider: largeRes.provider,
          modelName: largeRes.modelName,
          tier: ModelTier.LARGE,
          success: true,
          escalatedFrom: priorTier,
          promptTokens: largeRes.promptTokens,
          completionTokens: largeRes.completionTokens,
          costUsd: largeRes.costUsd,
          latencyMs: largeRes.latencyMs,
        });
        return {
          response: largeRes,
          tierUsed: ModelTier.LARGE,
          fallbackUsed,
          escalatedToLarge: true,
          attempts,
        };
      } catch (error) {
        // Keep the valid smaller-tier answer if LARGE escalation fails
        attempts.push({
          provider: LlmProviderType.CLOUD,
          modelName: this.options.cloudProvider.modelName,
          tier: ModelTier.LARGE,
          success: false,
          escalatedFrom: priorTier,
          error: error instanceof Error ? error.message : 'Large escalation failed',
          promptTokens: 0,
          completionTokens: 0,
          costUsd: 0,
          latencyMs: 0,
        });
      }
    }

    return {
      response: primaryResponse,
      tierUsed,
      fallbackUsed,
      escalatedToLarge: false,
      attempts,
    };
  }

  private resolveCandidateProviders(input: ModelRouteInput): LlmProviderType[] {
    if (input.dataSovereign) {
      return this.options.ollamaProvider ? [LlmProviderType.OLLAMA] : [];
    }

    if (!input.budgetAllowsCloud) {
      return this.options.ollamaProvider ? [LlmProviderType.OLLAMA] : [];
    }

    const baseOrder =
      input.providerOrder && input.providerOrder.length > 0
        ? uniqueProviders(input.providerOrder)
        : [...DEFAULT_PROVIDER_ORDER];

    // Ensure both configured adapters can serve as fallback even if tenant providerOrder omits one
    const withFallbacks = uniqueProviders([
      ...baseOrder,
      LlmProviderType.OLLAMA,
      LlmProviderType.CLOUD,
    ]);

    if (input.preferredTier === ModelTier.LARGE && withFallbacks.includes(LlmProviderType.CLOUD)) {
      return uniqueProviders([LlmProviderType.CLOUD, ...withFallbacks]);
    }

    return withFallbacks.filter((providerType) => Boolean(this.getProvider(providerType)));
  }

  private getProvider(providerType: LlmProviderType): LLMProvider | undefined {
    return providerType === LlmProviderType.CLOUD
      ? this.options.cloudProvider
      : this.options.ollamaProvider;
  }
}
