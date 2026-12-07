import { LlmProviderType } from '@synaprule/shared';
import { ServiceUnavailableError } from '../../../shared/errors/app-error.js';
import {
  extractSelfConfidence,
  type LLMProvider,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
} from './llm-provider.js';

export interface OllamaLLMAdapterOptions {
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OllamaChatResponsePayload {
  model?: unknown;
  message?: {
    content?: unknown;
  };
  prompt_eval_count?: unknown;
  eval_count?: unknown;
  error?: unknown;
}

/**
 * Local open-weight Ollama HTTP adapter (`FR-4.3`, `FR-4.4`, `http://localhost:11434`).
 * Incurs zero external API cost and keeps all data on-host in Data-Sovereign mode.
 */
export class OllamaLLMAdapter implements LLMProvider {
  public readonly providerType = LlmProviderType.OLLAMA;
  public readonly modelName: string;

  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OllamaLLMAdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.modelName = options.model;
    this.timeoutMs = options.timeoutMs ?? 45_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public isAvailable(): boolean {
    return this.baseUrl.length > 0 && this.modelName.trim().length > 0;
  }

  public async complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    if (!this.isAvailable()) {
      throw new ServiceUnavailableError(
        'Ollama LLM provider is not configured',
        'LLM_PROVIDER_UNAVAILABLE',
      );
    }

    const selectedModel = request.model ?? this.modelName;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: selectedModel,
          messages: request.messages,
          stream: false,
          ...(request.jsonMode ? { format: 'json' } : {}),
          options: {
            temperature: request.temperature ?? 0.2,
            ...(request.maxTokens !== undefined ? { num_predict: request.maxTokens } : {}),
          },
        }),
        signal: controller.signal,
      });

      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (!response.ok) {
        let detail = `Ollama LLM failed with status ${response.status}`;
        try {
          const errJson = (await response.json()) as OllamaChatResponsePayload;
          if (typeof errJson.error === 'string' && errJson.error.trim()) {
            detail = errJson.error.trim();
          }
        } catch {
          // ignore non-JSON error body
        }
        throw new ServiceUnavailableError(detail, 'LLM_PROVIDER_ERROR');
      }

      const payload = (await response.json()) as OllamaChatResponsePayload;
      const content = payload.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new ServiceUnavailableError(
          'Ollama LLM returned an empty completion payload',
          'LLM_PROVIDER_ERROR',
        );
      }

      const promptTokens =
        typeof payload.prompt_eval_count === 'number'
          ? Math.max(0, Math.trunc(payload.prompt_eval_count))
          : 0;
      const completionTokens =
        typeof payload.eval_count === 'number' ? Math.max(0, Math.trunc(payload.eval_count)) : 0;

      return {
        provider: LlmProviderType.OLLAMA,
        modelName:
          typeof payload.model === 'string' && payload.model ? payload.model : selectedModel,
        content,
        promptTokens,
        completionTokens,
        costUsd: 0,
        latencyMs,
        selfConfidence: extractSelfConfidence(content),
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableError) {
        throw error;
      }
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? `Ollama LLM request timed out after ${this.timeoutMs}ms`
          : error instanceof Error
            ? `Ollama LLM unreachable: ${error.message}`
            : 'Ollama LLM request failed';
      throw new ServiceUnavailableError(message, 'LLM_PROVIDER_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }
}
