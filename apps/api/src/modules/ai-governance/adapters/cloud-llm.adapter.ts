import { LlmProviderType, ModelTier } from '@synaprule/shared';
import { ServiceUnavailableError } from '../../../shared/errors/app-error.js';
import {
  extractSelfConfidence,
  roundCostUsd,
  type LLMProvider,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
} from './llm-provider.js';

export interface CloudLLMAdapterOptions {
  baseUrl: string;
  apiKey?: string;
  model: string;
  largeModel?: string;
  timeoutMs?: number;
  inputCostPer1kTokensUsd?: number;
  outputCostPer1kTokensUsd?: number;
  fetchImpl?: typeof fetch;
}

interface OpenAiChatCompletionPayload {
  model?: unknown;
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
  };
  error?: {
    message?: unknown;
  };
}

/**
 * OpenAI-compatible commercial Cloud LLM adapter (`FR-4.3`).
 * Receives only PII-masked prompts from `AIGovernanceFacade`.
 */
export class CloudLLMAdapter implements LLMProvider {
  public readonly providerType = LlmProviderType.CLOUD;
  public readonly modelName: string;

  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly largeModel: string;
  private readonly timeoutMs: number;
  private readonly inputCostPer1kTokensUsd: number;
  private readonly outputCostPer1kTokensUsd: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CloudLLMAdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = (options.apiKey ?? '').trim();
    this.modelName = options.model;
    this.largeModel = options.largeModel ?? options.model;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.inputCostPer1kTokensUsd = options.inputCostPer1kTokensUsd ?? 0.00015;
    this.outputCostPer1kTokensUsd = options.outputCostPer1kTokensUsd ?? 0.0006;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public isAvailable(): boolean {
    return this.baseUrl.length > 0 && this.apiKey.length > 0;
  }

  public async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    if (!this.isAvailable()) {
      throw new ServiceUnavailableError(
        'Cloud LLM provider is not configured (missing API key)',
        'LLM_PROVIDER_UNAVAILABLE',
      );
    }

    const selectedModel =
      request.model ?? (request.tier === ModelTier.LARGE ? this.largeModel : this.modelName);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'X-Tenant-Id': request.tenantId,
        },
        body: JSON.stringify({
          model: selectedModel,
          messages: request.messages,
          temperature: request.temperature ?? 0.2,
          ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
          ...(request.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });

      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (!response.ok) {
        let detail = `Cloud LLM failed with status ${response.status}`;
        try {
          const errJson = (await response.json()) as OpenAiChatCompletionPayload;
          if (typeof errJson.error?.message === 'string' && errJson.error.message.trim()) {
            detail = errJson.error.message.trim();
          }
        } catch {
          // ignore non-JSON error body
        }
        throw new ServiceUnavailableError(detail, 'LLM_PROVIDER_ERROR');
      }

      const payload = (await response.json()) as OpenAiChatCompletionPayload;
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new ServiceUnavailableError(
          'Cloud LLM returned an empty completion payload',
          'LLM_PROVIDER_ERROR',
        );
      }

      const promptTokens =
        typeof payload.usage?.prompt_tokens === 'number'
          ? Math.max(0, Math.trunc(payload.usage.prompt_tokens))
          : 0;
      const completionTokens =
        typeof payload.usage?.completion_tokens === 'number'
          ? Math.max(0, Math.trunc(payload.usage.completion_tokens))
          : 0;

      const tierMultiplier =
        request.tier === ModelTier.LARGE && this.largeModel !== this.modelName ? 10 : 1;
      const costUsd = roundCostUsd(
        ((promptTokens / 1000) * this.inputCostPer1kTokensUsd +
          (completionTokens / 1000) * this.outputCostPer1kTokensUsd) *
          tierMultiplier,
      );

      return {
        provider: LlmProviderType.CLOUD,
        modelName:
          typeof payload.model === 'string' && payload.model ? payload.model : selectedModel,
        content,
        promptTokens,
        completionTokens,
        costUsd,
        latencyMs,
        selfConfidence: extractSelfConfidence(content),
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableError) {
        throw error;
      }
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? `Cloud LLM request timed out after ${this.timeoutMs}ms`
          : error instanceof Error
            ? `Cloud LLM unreachable: ${error.message}`
            : 'Cloud LLM request failed';
      throw new ServiceUnavailableError(message, 'LLM_PROVIDER_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }
}
