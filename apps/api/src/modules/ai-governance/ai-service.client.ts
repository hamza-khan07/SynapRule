import { z } from 'zod';
import { DocumentFormat, DocumentFormatSchema, UuidSchema } from '@synaprule/shared';
import { ServiceUnavailableError } from '../../shared/errors/app-error.js';

export type EmbedMode = 'query' | 'passage';

const MAX_EMBED_BATCH_SIZE = 256;

export const EmbedRequestSchema = z.object({
  tenantId: UuidSchema,
  texts: z.array(z.string().trim().min(1)).min(1),
  mode: z.enum(['query', 'passage']),
});
export type EmbedRequest = z.infer<typeof EmbedRequestSchema>;

export const EmbedResponseSchema = z.object({
  embeddings: z.array(z.array(z.number())),
  model: z.string().min(1),
  dimension: z.number().int().positive(),
  count: z.number().int().nonnegative(),
});
export type EmbedResponse = z.infer<typeof EmbedResponseSchema>;

export const ParsedClauseSchema = z.object({
  sectionNo: z.string().nullable(),
  heading: z.string().nullable(),
  body: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
});
export type ParsedClause = z.infer<typeof ParsedClauseSchema>;

export const ParseResponseSchema = z.object({
  filename: z.string().min(1),
  contentType: z.enum(['pdf', 'docx']),
  pageCount: z.number().int().min(1),
  clauseCount: z.number().int().min(0),
  clauses: z.array(ParsedClauseSchema),
});
export type ParseResponse = z.infer<typeof ParseResponseSchema>;

export const RetrieveCandidateInputSchema = z.object({
  clauseId: UuidSchema,
  sectionNo: z.string().default(''),
  heading: z.string().default(''),
  body: z.string().trim().min(1),
  keywordRank: z.number().int().min(1).nullable().optional(),
  vectorRank: z.number().int().min(1).nullable().optional(),
});
export type RetrieveCandidateInput = z.infer<typeof RetrieveCandidateInputSchema>;

export const RetrieveRequestSchema = z.object({
  tenantId: UuidSchema,
  query: z.string().trim().min(1),
  candidates: z.array(RetrieveCandidateInputSchema).max(500),
  topK: z.number().int().min(1).max(50).optional(),
  scoreThreshold: z.number().min(0).max(1).nullable().optional(),
});
export type RetrieveRequest = z.infer<typeof RetrieveRequestSchema>;

export const RetrievedClauseSchema = z.object({
  clauseId: z.string().min(1),
  sectionNo: z.string(),
  heading: z.string(),
  body: z.string().min(1),
  score: z.number().min(0).max(1),
  rrfScore: z.number().positive(),
  keywordRank: z.number().int().min(1).nullable(),
  vectorRank: z.number().int().min(1).nullable(),
  rank: z.number().int().min(1),
});
export type RetrievedClause = z.infer<typeof RetrievedClauseSchema>;

export const RetrieveResponseSchema = z.object({
  query: z.string().min(1),
  results: z.array(RetrievedClauseSchema),
  count: z.number().int().min(0),
  topK: z.number().int().min(1),
  inScope: z.boolean(),
  bestScore: z.number().min(0).max(1),
  threshold: z.number().min(0).max(1),
  model: z.string().min(1),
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
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  public async embed(input: {
    tenantId: string;
    texts: string[];
    mode: EmbedMode;
  }): Promise<EmbedResponse> {
    const req = EmbedRequestSchema.parse(input);
    const allEmbeddings: number[][] = [];
    let modelName = 'intfloat/multilingual-e5-small';
    let dimension = 384;

    for (let i = 0; i < req.texts.length; i += MAX_EMBED_BATCH_SIZE) {
      const batch = req.texts.slice(i, i + MAX_EMBED_BATCH_SIZE);
      const raw = await this.postJson('/embed', req.tenantId, {
        texts: batch,
        input_type: req.mode,
      });
      const parsed = this.parseResponse(EmbedResponseSchema, raw, '/embed');
      modelName = parsed.model;
      dimension = parsed.dimension;
      allEmbeddings.push(...parsed.embeddings);
    }

    return {
      embeddings: allEmbeddings,
      model: modelName,
      dimension,
      count: allEmbeddings.length,
    };
  }

  public async parse(input: {
    tenantId: string;
    fileName: string;
    format: DocumentFormat;
    buffer: Buffer;
  }): Promise<ParseResponse> {
    const tenantId = UuidSchema.parse(input.tenantId);
    const format = DocumentFormatSchema.parse(input.format);
    const ext = format === DocumentFormat.PDF ? '.pdf' : '.docx';
    const fileName = input.fileName.toLowerCase().endsWith(ext)
      ? input.fileName
      : `${input.fileName}${ext}`;
    const mimeType =
      format === DocumentFormat.PDF
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    const formData = new FormData();
    formData.append('file', new Blob([new Uint8Array(input.buffer)], { type: mimeType }), fileName);

    const raw = await this.postMultipart('/parse', tenantId, formData);
    const normalized = this.normalizeParsePayload(raw);
    return this.parseResponse(ParseResponseSchema, normalized, '/parse');
  }

  public async retrieve(input: RetrieveRequest): Promise<RetrieveResponse> {
    const req = RetrieveRequestSchema.parse(input);
    const raw = await this.postJson('/retrieve', req.tenantId, {
      query: req.query,
      candidates: req.candidates.map((c) => ({
        clause_id: c.clauseId,
        section_no: c.sectionNo,
        heading: c.heading,
        body: c.body,
        ...(c.keywordRank !== undefined && c.keywordRank !== null
          ? { keyword_rank: c.keywordRank }
          : {}),
        ...(c.vectorRank !== undefined && c.vectorRank !== null
          ? { vector_rank: c.vectorRank }
          : {}),
      })),
      ...(req.topK !== undefined ? { top_k: req.topK } : {}),
      ...(req.scoreThreshold !== undefined ? { score_threshold: req.scoreThreshold } : {}),
    });

    const normalized = this.normalizeRetrievePayload(raw);
    return this.parseResponse(RetrieveResponseSchema, normalized, '/retrieve');
  }

  private normalizeParsePayload(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null) {
      return raw;
    }
    const obj = raw as Record<string, unknown>;
    const rawClauses = Array.isArray(obj.clauses) ? obj.clauses : [];
    return {
      filename: obj.filename,
      contentType: obj.contentType ?? obj.content_type,
      pageCount: obj.pageCount ?? obj.page_count,
      clauseCount: obj.clauseCount ?? obj.clause_count ?? rawClauses.length,
      clauses: rawClauses.map((c, idx) => {
        if (typeof c !== 'object' || c === null) return c;
        const item = c as Record<string, unknown>;
        const rawSection = item.sectionNo ?? item.section_no;
        const rawHeading = item.heading;
        const rawOrder = item.orderIndex ?? item.order ?? idx + 1;
        return {
          sectionNo:
            typeof rawSection === 'string' && rawSection.trim().length > 0
              ? rawSection.trim()
              : null,
          heading:
            typeof rawHeading === 'string' && rawHeading.trim().length > 0
              ? rawHeading.trim()
              : null,
          body: item.body,
          orderIndex: typeof rawOrder === 'number' ? rawOrder : idx + 1,
        };
      }),
    };
  }

  private normalizeRetrievePayload(raw: unknown): unknown {
    if (typeof raw !== 'object' || raw === null) {
      return raw;
    }
    const obj = raw as Record<string, unknown>;
    const rawResults = Array.isArray(obj.results) ? obj.results : [];
    return {
      query: obj.query,
      count: obj.count ?? rawResults.length,
      topK: obj.topK ?? obj.top_k,
      inScope: obj.inScope ?? obj.in_scope,
      bestScore: obj.bestScore ?? obj.best_score,
      threshold: obj.threshold,
      model: obj.model,
      results: rawResults.map((r) => {
        if (typeof r !== 'object' || r === null) return r;
        const item = r as Record<string, unknown>;
        return {
          clauseId: item.clauseId ?? item.clause_id,
          sectionNo: item.sectionNo ?? item.section_no ?? '',
          heading: item.heading ?? '',
          body: item.body,
          score: item.score,
          rrfScore: item.rrfScore ?? item.rrf_score,
          keywordRank: item.keywordRank ?? item.keyword_rank ?? null,
          vectorRank: item.vectorRank ?? item.vector_rank ?? null,
          rank: item.rank,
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
    return this.executeRequest(endpoint, tenantId, {
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-Id': tenantId,
      },
      body: JSON.stringify(body),
    });
  }

  private async postMultipart(
    endpoint: string,
    tenantId: string,
    formData: FormData,
  ): Promise<unknown> {
    return this.executeRequest(endpoint, tenantId, {
      headers: {
        'X-Tenant-Id': tenantId,
      },
      body: formData,
    });
  }

  private async executeRequest(
    endpoint: string,
    _tenantId: string,
    init: { headers: Record<string, string>; body: RequestInit['body'] },
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: init.headers,
        body: init.body,
        signal: controller.signal,
      });

      if (!response.ok) {
        let detail = `AI service ${endpoint} failed with status ${response.status}`;
        try {
          const errBody = (await response.json()) as { detail?: unknown };
          if (typeof errBody?.detail === 'string' && errBody.detail.trim().length > 0) {
            detail = errBody.detail.trim();
          }
        } catch {
          // ignore non-JSON error bodies
        }
        throw new ServiceUnavailableError(detail, 'AI_SERVICE_ERROR');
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
