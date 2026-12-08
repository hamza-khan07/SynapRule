import crypto from 'node:crypto';
import {
  DocumentFormat,
  DocumentStatus,
  DocumentType,
  DomainEventTypes,
  createDomainEvent,
  type ClauseDto,
  type CreatePolicyPackRequest,
  type DocumentVersionDto,
  type DomainEventBusPort,
  type PolicyPackDto,
} from '@synaprule/shared';
import { BadRequestError, NotFoundError } from '../../shared/errors/app-error.js';
import type { AIGovernanceFacade } from '../ai-governance/index.js';
import type { IngestionQueuePort, PolicyIngestionJobPayload } from './ingestion.queue.js';
import type {
  ClauseDocumentInfo,
  HybridClauseCandidate,
  PolicyDocumentSummaryDto,
  PolicyManagementRepository,
  UpdatePolicyPackInput,
} from './repository.js';
import type { ObjectStoragePort } from './storage.js';

export const MAX_POLICY_FILE_BYTES = 50 * 1024 * 1024;
export const EXPECTED_EMBEDDING_DIM = 384;

const PDF_MIME_TYPES = new Set(['application/pdf']);
const DOCX_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
]);

export interface UploadPolicyDocumentInput {
  tenantId: string;
  actorUserId: string;
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versionLabel: string;
  effectiveDate?: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

export interface PolicyManagementServiceDeps {
  repository: PolicyManagementRepository;
  storage: ObjectStoragePort;
  ingestionQueue: IngestionQueuePort;
  aiGovernance: Pick<AIGovernanceFacade, 'parseDocument' | 'embedTexts'>;
  eventBus: DomainEventBusPort;
}

function detectDocumentFormat(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): { format: DocumentFormat; contentType: string; ext: string } {
  const lowerName = fileName.trim().toLowerCase();
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';

  const looksPdf = lowerName.endsWith('.pdf') || PDF_MIME_TYPES.has(normalizedMime);
  if (looksPdf) {
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestError(
        'Uploaded PDF file has an invalid PDF header',
        undefined,
        'INVALID_PDF_FILE',
      );
    }
    return {
      format: DocumentFormat.PDF,
      contentType: 'application/pdf',
      ext: 'pdf',
    };
  }

  const looksDocx = lowerName.endsWith('.docx') || DOCX_MIME_TYPES.has(normalizedMime);
  if (looksDocx && lowerName.endsWith('.docx')) {
    if (buffer.byteLength < 2 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new BadRequestError(
        'Uploaded DOCX file has an invalid archive header',
        undefined,
        'INVALID_DOCX_FILE',
      );
    }
    return {
      format: DocumentFormat.DOCX,
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ext: 'docx',
    };
  }

  throw new BadRequestError(
    'Only PDF and DOCX policy documents are supported',
    undefined,
    'UNSUPPORTED_FILE_FORMAT',
  );
}

function formatClauseForEmbedding(clause: {
  sectionNo: string | null;
  heading: string | null;
  body: string;
}): string {
  const header = [clause.sectionNo, clause.heading]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  return header.length > 0 ? `${header}\n${clause.body}` : clause.body;
}

function sanitizeIngestionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Policy ingestion failed';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Policy ingestion failed';
}

/**
 * Policy Pack CRUD, MinIO upload, BullMQ ingestion orchestration, and status tracking (`FR-1.1`..`FR-1.3`, `FR-1.8`).
 */
export class PolicyManagementService {
  constructor(private readonly deps: PolicyManagementServiceDeps) {}

  public async listPolicyPacks(tenantId: string): Promise<PolicyPackDto[]> {
    return this.deps.repository.listPolicyPacks(tenantId);
  }

  public async getPolicyPack(tenantId: string, packId: string): Promise<PolicyPackDto> {
    const pack = await this.deps.repository.getPolicyPackById(tenantId, packId);
    if (!pack) {
      throw new NotFoundError('Policy pack not found');
    }
    return pack;
  }

  public async createPolicyPack(
    tenantId: string,
    input: CreatePolicyPackRequest,
  ): Promise<PolicyPackDto> {
    return this.deps.repository.createPolicyPack(tenantId, input);
  }

  public async updatePolicyPack(
    tenantId: string,
    packId: string,
    input: UpdatePolicyPackInput,
  ): Promise<PolicyPackDto> {
    const updated = await this.deps.repository.updatePolicyPack(tenantId, packId, input);
    if (!updated) {
      throw new NotFoundError('Policy pack not found');
    }
    return updated;
  }

  public async deletePolicyPack(tenantId: string, packId: string): Promise<void> {
    const deleted = await this.deps.repository.deletePolicyPack(tenantId, packId);
    if (!deleted) {
      throw new NotFoundError('Policy pack not found');
    }
  }

  public async deleteDocument(tenantId: string, documentId: string): Promise<void> {
    const { deleted, objectKeys } = await this.deps.repository.deleteDocument(tenantId, documentId);
    if (!deleted) {
      throw new NotFoundError('Policy document not found');
    }
    if (objectKeys.length > 0) {
      await Promise.allSettled(objectKeys.map((key) => this.deps.storage.deleteObject(key)));
    }
  }

  public async uploadPolicyDocument(
    input: UploadPolicyDocumentInput,
  ): Promise<{ documentId: string; version: DocumentVersionDto }> {
    const pack = await this.deps.repository.getPolicyPackById(input.tenantId, input.policyPackId);
    if (!pack) {
      throw new NotFoundError('Policy pack not found');
    }

    if (input.buffer.byteLength === 0) {
      throw new BadRequestError('Uploaded file cannot be empty', undefined, 'EMPTY_FILE');
    }

    if (input.buffer.byteLength > MAX_POLICY_FILE_BYTES) {
      throw new BadRequestError(
        'Uploaded policy document exceeds maximum 50 MB limit',
        undefined,
        'FILE_TOO_LARGE',
      );
    }

    const { format, contentType, ext } = detectDocumentFormat(
      input.fileName,
      input.mimeType,
      input.buffer,
    );

    const objectKey = `tenants/${input.tenantId}/policies/${input.policyPackId}/${crypto.randomUUID()}.${ext}`;
    await this.deps.storage.putObject({
      key: objectKey,
      body: input.buffer,
      contentType,
    });

    const created = await this.deps.repository.createUploadedDocumentVersion({
      tenantId: input.tenantId,
      policyPackId: input.policyPackId,
      title: input.title,
      documentType: input.documentType,
      versionLabel: input.versionLabel,
      format,
      objectKey,
      fileSizeBytes: input.buffer.byteLength,
      effectiveDate: input.effectiveDate,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.POLICY_DOCUMENT_UPLOADED,
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        payload: {
          documentId: created.documentId,
          documentVersionId: created.version.id,
          policyPackId: input.policyPackId,
          title: input.title,
        },
      }),
    );

    await this.deps.ingestionQueue.enqueue({
      tenantId: input.tenantId,
      documentId: created.documentId,
      documentVersionId: created.version.id,
      objectKey,
      format,
    });

    return {
      documentId: created.documentId,
      version: created.version,
    };
  }

  public async listDocuments(
    tenantId: string,
    policyPackId: string,
  ): Promise<PolicyDocumentSummaryDto[]> {
    await this.getPolicyPack(tenantId, policyPackId);
    return this.deps.repository.listDocumentsByPack(tenantId, policyPackId);
  }

  public async getDocumentVersionStatus(
    tenantId: string,
    versionId: string,
  ): Promise<DocumentVersionDto> {
    const version = await this.deps.repository.getDocumentVersion(tenantId, versionId);
    if (!version) {
      throw new NotFoundError('Document version not found');
    }
    return {
      id: version.id,
      tenantId: version.tenantId,
      documentId: version.documentId,
      versionLabel: version.versionLabel,
      format: version.format,
      status: version.status,
      fileSizeBytes: version.fileSizeBytes,
      clauseCount: version.clauseCount,
      errorMessage: version.errorMessage,
      effectiveDate: version.effectiveDate,
      createdAt: version.createdAt,
      updatedAt: version.updatedAt,
    };
  }

  public async listClauses(tenantId: string, versionId: string): Promise<ClauseDto[]> {
    await this.getDocumentVersionStatus(tenantId, versionId);
    return this.deps.repository.listClausesByVersion(tenantId, versionId);
  }

  /**
   * BullMQ ingestion job processor: `PARSING -> /parse -> /embed ("passage") -> save clauses -> INDEXED`
   * (or `FAILED` + sanitized error message on failure).
   */
  public async assertPackExists(tenantId: string, policyPackId: string): Promise<void> {
    await this.getPolicyPack(tenantId, policyPackId);
  }

  public async listClausesByPack(
    tenantId: string,
    policyPackId: string,
    clauseIds?: readonly string[],
  ): Promise<ClauseDto[]> {
    await this.getPolicyPack(tenantId, policyPackId);
    if (this.deps.repository.listClausesByPack) {
      return this.deps.repository.listClausesByPack(tenantId, policyPackId, clauseIds);
    }
    const docs = await this.deps.repository.listDocumentsByPack(tenantId, policyPackId);
    const clauses: ClauseDto[] = [];
    for (const doc of docs) {
      for (const ver of doc.versions) {
        const verClauses = await this.deps.repository.listClausesByVersion(tenantId, ver.id);
        clauses.push(...verClauses);
      }
    }
    if (clauseIds && clauseIds.length > 0) {
      const wanted = new Set(clauseIds);
      return clauses.filter((c) => wanted.has(c.id));
    }
    return clauses;
  }

  public async getClausesWithDocumentsByIds(
    tenantId: string,
    clauseIds: readonly string[],
  ): Promise<ClauseDocumentInfo[]> {
    if (this.deps.repository.getClausesWithDocumentsByIds) {
      return this.deps.repository.getClausesWithDocumentsByIds(tenantId, clauseIds);
    }
    return [];
  }

  public async searchHybridClauseCandidates(
    tenantId: string,
    queryText: string,
    queryEmbedding: readonly number[],
    policyPackId?: string,
    limit = 20,
  ): Promise<HybridClauseCandidate[]> {
    if (this.deps.repository.searchHybridClauseCandidates) {
      return this.deps.repository.searchHybridClauseCandidates(
        tenantId,
        queryText,
        queryEmbedding,
        policyPackId,
        limit,
      );
    }
    return [];
  }

  public async processIngestionJob(payload: PolicyIngestionJobPayload): Promise<void> {
    await this.deps.repository.updateDocumentVersionStatus(
      payload.tenantId,
      payload.documentVersionId,
      {
        status: DocumentStatus.PARSING,
        errorMessage: null,
      },
    );

    try {
      const fileBuffer = await this.deps.storage.getObject(payload.objectKey);
      const fileName =
        payload.objectKey.split('/').pop() ?? `policy.${payload.format.toLowerCase()}`;

      const parsed = await this.deps.aiGovernance.parseDocument({
        tenantId: payload.tenantId,
        fileName,
        format: payload.format,
        buffer: fileBuffer,
      });

      if (parsed.clauses.length === 0) {
        throw new Error('No clauses could be extracted from policy document');
      }

      const embedded = await this.deps.aiGovernance.embedTexts({
        tenantId: payload.tenantId,
        texts: parsed.clauses.map(formatClauseForEmbedding),
        mode: 'passage',
      });

      if (
        embedded.dimension !== EXPECTED_EMBEDDING_DIM ||
        embedded.embeddings.length !== parsed.clauses.length
      ) {
        throw new Error('AI embedding response count or dimension mismatch');
      }

      const clausesWithVectors = parsed.clauses.map((clause, index) => {
        const embedding = embedded.embeddings[index];
        if (!embedding || embedding.length !== EXPECTED_EMBEDDING_DIM) {
          throw new Error(`Invalid embedding vector at clause index ${index}`);
        }
        return {
          sectionNo: clause.sectionNo,
          heading: clause.heading,
          body: clause.body,
          orderIndex: clause.orderIndex,
          embedding,
        };
      });

      const clauseCount = await this.deps.repository.saveClausesWithEmbeddings(
        payload.tenantId,
        payload.documentVersionId,
        clausesWithVectors,
      );

      await this.deps.repository.updateDocumentVersionStatus(
        payload.tenantId,
        payload.documentVersionId,
        {
          status: DocumentStatus.INDEXED,
          clauseCount,
          errorMessage: null,
        },
      );

      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.POLICY_DOCUMENT_INDEXED,
          tenantId: payload.tenantId,
          actorUserId: null,
          payload: {
            documentId: payload.documentId,
            documentVersionId: payload.documentVersionId,
            clauseCount,
          },
        }),
      );
    } catch (err) {
      const errorMessage = sanitizeIngestionError(err);
      await this.deps.repository.updateDocumentVersionStatus(
        payload.tenantId,
        payload.documentVersionId,
        {
          status: DocumentStatus.FAILED,
          errorMessage,
        },
      );

      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.POLICY_DOCUMENT_FAILED,
          tenantId: payload.tenantId,
          actorUserId: null,
          payload: {
            documentId: payload.documentId,
            documentVersionId: payload.documentVersionId,
            status: DocumentStatus.FAILED,
            reason: errorMessage,
          },
        }),
      );

      throw err;
    }
  }
}
