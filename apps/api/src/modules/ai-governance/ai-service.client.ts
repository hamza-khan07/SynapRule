import { z } from 'zod';
import {
  DocumentFormatSchema,
  PolicySearchResultDtoSchema,
  UuidSchema,
  type DocumentFormat,
  type PolicySearchResultDto,
} from '@synaprule/shared';
import { ServiceUnavailableError } from '../../shared/errors/app-error.js';

export type EmbedMode = 'query' | 'passage';

export const EmbedRequestSchema = z.object({
  tenantId: UuidSchema,
  texts: z.array(z.string().min(1)).min(1),
  mode: z.enum(['query', 'passage']),
});
export type EmbedRequest = z.infer<typeof EmbedRequestSchema>;

export const EmbedResponseSchema = z.object({
  model: z.string().min(1),
  dim: z.number().int().positive(),
  embeddings: z.array(z.array(z.number())),
});
export type EmbedResponse = z.infer<typeof EmbedResponseSchema>;

export const ParseRequestSchema = z.object({
  tenantId: UuidSchema,
  documentVersionId: UuidSchema,
  objectKey: z.string().min(1),
  format: DocumentFormatSchema,
});
export type ParseRequest = z.infer<typeof ParseRequestSchema>;

export const ParsedClauseSchema = z.object({
  sectionNo: z.string().nullable(),
  heading: z.string().nullable(),
  body: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
});
export type ParsedClause = z.infer<typeof ParsedClauseSchema>;

export const ParseResponseSchema = z.object({
  clauses: z.array(ParsedClauseSchema),
});
export type ParseResponse = z.infer<typeof ParseResponseSchema>;

export const RetrieveRequestSchema = z.object({
  tenantId: UuidSchema,
  query: z.string().min(1),
  policyPackId: UuidSchema.optional(),
  topK: z.number().int().min(1).max(20).default(5),
});
export type RetrieveRequest = z.infer<typeof RetrieveRequestSchema>;

export const RetrieveResponseSchema = z.object({
  results: z.array(PolicySearchResultDtoSchema),
});
export type RetrieveResponse = z.infer<typeof RetrieveResponseSchema>;

export interface AiServiceClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Internal HTTP client for stateless Python FastAPI `services/ai` endpoints
 * (`/embed`, `/parse`, `/retrieve`). Must ONLY be invoked via `AIGovernanceFacade` (ADR-002).
 */
export class AiServiceClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AiServiceClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  public async embed(input: {
    tenantId: string;
    texts: string[];
    mode: EmbedMode;
  }): Promise<EmbedResponse> {
    const req = EmbedRequestSchema.parse(input);
    const raw = await this.postJson('/embed', req.tenantId, {
      tenant_id: req.tenantId,
      texts: req.texts,
      mode: req.mode,
    });
    return this.parseResponse(EmbedResponseSchema, raw, '/embed');
  }

  public async parse(input: {
    tenantId: string;
    documentVersionId: string;
    objectKey: string;
    format: DocumentFormat;
  }): Promise<ParseResponse> {
    const req = ParseRequestSchema.parse(input);
    const raw = await this.postJson('/parse', req.tenantId, {
      tenant_id: req.tenantId,
      document_version_id: req.documentVersionId,
      object_key: req.objectKey,
      format: req.format,
    });

    const normalized = this.normalizeParsePayload(raw);
    return this.parseResponse(ParseResponseSchema, normalized, '/parse');
  }

  public async retrieve(input: {
    tenantId: string;
    query: string;
    policyPackId?: string;
    topK?: number;
  }): Promise<{ results: PolicySearchResultDto[] }> {
    const req = RetrieveRequestSchema.parse(input);
    const raw = await this.postJson('/retrieve', req.tenantId, {
      tenant_id: req.tenantId,
      query: req.query,
      ...(req.policyPackId !== undefined ? { policy_pack_id: req.policyPackId } : {}),
      top_k: req.topK,
    });

    const normalized = this.normalizeRetrievePayload(raw);
    return this.parseResponse(RetrieveResponseSchema, normalized, '/retrieve');
  }

  private normalizeParsePayload(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null) {
      return raw;
    }
    const obj = raw as { clauses?: unknown[] };
    if (!Array.isArray(obj.clauses)) {
      return raw;
    }
    return {
      clauses: obj.clauses.map((c) => {
        if (typeof c !== 'object' || c === null) return c;
        const item = c as Record<string, unknown>;
        return {
          sectionNo: item.sectionNo ?? item.section_no ?? null,
          heading: item.heading ?? null,
          body: item.body,
          orderIndex: item.orderIndex ?? item.order_index,
        };
      }),
    };
  }

  private normalizeRetrievePayload(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null) {
      return raw;
    }
    const obj = raw as { results?: unknown[] };
    if (!Array.isArray(obj.results)) {
      return raw;
    }
    return {
      results: obj.results.map((r) => {
        if (typeof r !== 'object' || r === null) return r;
        const item = r as Record<string, unknown>;
        return {
          clauseId: item.clauseId ?? item.clause_id,
          documentId: item.documentId ?? item.document_id,
          documentTitle: item.documentTitle ?? item.document_title,
          sectionNo: item.sectionNo ?? item.section_no ?? null,
          heading: item.heading ?? null,
          body: item.body,
          score: item.score,
        };
      }),
    };
  }

  private parseResponse<T>(schema: z.ZodType<T>, raw: unknown, endpoint: string): T {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new ServiceUnavailableError(
        `AI service returned an invalid payload for ${endpoint}`,
        'AI_SERVICE_INVALID_RESPONSE',
      );
    }
    return parsed.data;
  }

  private async postJson(
    endpoint: string,
    tenantId: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Tenant-Id': tenantId,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new ServiceUnavailableError(
          `AI service ${endpoint} failed with status ${response.status}`,
          'AI_SERVICE_ERROR',
        );
      }

      return await response.json();
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      throw new ServiceUnavailableError(`AI service ${endpoint} is unreachable`, 'AI_SERVICE_DOWN');
    } finally {
      clearTimeout(timer);
    }
  }
}
