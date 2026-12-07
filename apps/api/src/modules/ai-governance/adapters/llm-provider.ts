import { LlmProviderType, ModelTier } from '@synaprule/shared';

export type LlmRoutableTier = Extract<ModelTier, 'LOCAL' | 'SMALL' | 'LARGE'>;

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletionRequest {
  tenantId: string;
  tier: LlmRoutableTier;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  model?: string;
}

export interface LlmCompletionResponse {
  provider: LlmProviderType;
  modelName: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
  /** Optional provider/response self-reported confidence in [0, 1] (SRDS Algorithm 1 line 12). */
  selfConfidence?: number;
}

/**
 * Provider-agnostic adapter contract hosted inside `ai-governance` (SRDS 5.2, ADR-002).
 */
export interface LLMProvider {
  readonly providerType: LlmProviderType;
  readonly modelName: string;
  isAvailable(): boolean;
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}

/**
 * Extracts an optional `selfConfidence` numeric field from JSON model output if present.
 */
export function extractSelfConfidence(content: string): number | undefined {
  const trimmed = content.trim();
  if (!trimmed.startsWith('{')) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(trimmed) as { selfConfidence?: unknown; self_confidence?: unknown };
    const candidate =
      typeof parsed.selfConfidence === 'number'
        ? parsed.selfConfidence
        : typeof parsed.self_confidence === 'number'
          ? parsed.self_confidence
          : undefined;
    if (candidate === undefined || !Number.isFinite(candidate)) {
      return undefined;
    }
    return Math.min(1, Math.max(0, candidate));
  } catch {
    return undefined;
  }
}

export function roundCostUsd(value: number): number {
  return Math.round(Math.max(0, value) * 1_000_000) / 1_000_000;
}
