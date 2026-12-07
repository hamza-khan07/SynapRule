import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  DocumentFormat,
  DocumentStatus,
  DocumentType,
  SectorType,
  type ClauseDto,
  type CreatePolicyPackRequest,
  type DocumentVersionDto,
  type PolicyPackDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { ConflictError } from '../../shared/errors/app-error.js';

export interface UpdatePolicyPackInput {
  name?: string;
  description?: string | null;
  sector?: SectorType;
  version?: string;
  isActive?: boolean;
}

export interface CreateUploadedDocumentInput {
  tenantId: string;
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versionLabel: string;
  format: DocumentFormat;
  objectKey: string;
  fileSizeBytes: number;
  effectiveDate?: string;
}

export interface PolicyDocumentSummaryDto {
  id: string;
  tenantId: string;
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versions: DocumentVersionDto[];
}

export interface ClauseWithEmbeddingInput {
  sectionNo: string | null;
  heading: string | null;
  body: string;
  orderIndex: number;
  embedding: number[];
}

export interface DocumentVersionWithObjectKey extends DocumentVersionDto {
  objectKey: string;
}

export interface PolicyManagementRepository {
  listPolicyPacks(tenantId: string): Promise<PolicyPackDto[]>;
  getPolicyPackById(tenantId: string, policyPackId: string): Promise<PolicyPackDto | null>;
  createPolicyPack(tenantId: string, input: CreatePolicyPackRequest): Promise<PolicyPackDto>;
  updatePolicyPack(
    tenantId: string,
    policyPackId: string,
    input: UpdatePolicyPackInput,
  ): Promise<PolicyPackDto | null>;
  deletePolicyPack(tenantId: string, policyPackId: string): Promise<boolean>;
  createUploadedDocumentVersion(
    input: CreateUploadedDocumentInput,
  ): Promise<{ documentId: string; version: DocumentVersionWithObjectKey }>;
  listDocumentsByPack(tenantId: string, policyPackId: string): Promise<PolicyDocumentSummaryDto[]>;
  getDocumentVersion(
    tenantId: string,
    versionId: string,
  ): Promise<DocumentVersionWithObjectKey | null>;
  updateDocumentVersionStatus(
    tenantId: string,
    versionId: string,
    update: { status: DocumentStatus; clauseCount?: number; errorMessage?: string | null },
  ): Promise<DocumentVersionDto | null>;
  saveClausesWithEmbeddings(
    tenantId: string,
    documentVersionId: string,
    clauses: ReadonlyArray<ClauseWithEmbeddingInput>,
  ): Promise<number>;
  listClausesByVersion(tenantId: string, documentVersionId: string): Promise<ClauseDto[]>;
  listClausesByPack?(
    tenantId: string,
    policyPackId: string,
    clauseIds?: readonly string[],
  ): Promise<ClauseDto[]>;
}

function mapPolicyPack(row: {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  sector: string;
  version: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): PolicyPackDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    description: row.description,
    sector: row.sector as SectorType,
    version: row.version,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapDocumentVersion(row: {
  id: string;
  tenantId: string;
  documentId: string;
  versionLabel: string;
  format: string;
  status: string;
  objectKey: string;
  fileSizeBytes: number;
  clauseCount: number;
  errorMessage: string | null;
  effectiveDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): DocumentVersionWithObjectKey {
  return {
    id: row.id,
    tenantId: row.tenantId,
    documentId: row.documentId,
    versionLabel: row.versionLabel,
    format: row.format as DocumentFormat,
    status: row.status as DocumentStatus,
    objectKey: row.objectKey,
    fileSizeBytes: row.fileSizeBytes,
    clauseCount: row.clauseCount,
    errorMessage: row.errorMessage,
    effectiveDate: row.effectiveDate ? row.effectiveDate.toISOString().slice(0, 10) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function formatPgVector(vector: readonly number[]): string {
  return `[${vector.join(',')}]`;
}

/**
 * Tenant-isolated Prisma repository for Policy Packs, documents, versions, and clauses (`FORCE RLS`).
 */
export class PrismaPolicyManagementRepository implements PolicyManagementRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async listPolicyPacks(tenantId: string): Promise<PolicyPackDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.policyPack.findMany({ orderBy: { createdAt: 'desc' } });
        return rows.map(mapPolicyPack);
      },
      this.dbOptions,
    );
  }

  public async getPolicyPackById(
    tenantId: string,
    policyPackId: string,
  ): Promise<PolicyPackDto | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const row = await tx.policyPack.findUnique({ where: { id: policyPackId } });
        return row ? mapPolicyPack(row) : null;
      },
      this.dbOptions,
    );
  }

  public async createPolicyPack(
    tenantId: string,
    input: CreatePolicyPackRequest,
  ): Promise<PolicyPackDto> {
    try {
      return await withTenantTransaction(
        this.prisma,
        tenantId,
        async (tx) => {
          const row = await tx.policyPack.create({
            data: {
              tenantId,
              name: input.name,
              description: input.description ?? null,
              sector: input.sector,
              version: input.version,
              isActive: true,
            },
          });
          return mapPolicyPack(row);
        },
        this.dbOptions,
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('A policy pack with this name and version already exists');
      }
      throw err;
    }
  }

  public async updatePolicyPack(
    tenantId: string,
    policyPackId: string,
    input: UpdatePolicyPackInput,
  ): Promise<PolicyPackDto | null> {
    try {
      return await withTenantTransaction(
        this.prisma,
        tenantId,
        async (tx) => {
          const existing = await tx.policyPack.findUnique({ where: { id: policyPackId } });
          if (!existing) {
            return null;
          }
          const row = await tx.policyPack.update({
            where: { id: policyPackId },
            data: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.description !== undefined ? { description: input.description } : {}),
              ...(input.sector !== undefined ? { sector: input.sector } : {}),
              ...(input.version !== undefined ? { version: input.version } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            },
          });
          return mapPolicyPack(row);
        },
        this.dbOptions,
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('A policy pack with this name and version already exists');
      }
      throw err;
    }
  }

  public async deletePolicyPack(tenantId: string, policyPackId: string): Promise<boolean> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const result = await tx.policyPack.deleteMany({ where: { id: policyPackId } });
        return result.count > 0;
      },
      this.dbOptions,
    );
  }

  public async createUploadedDocumentVersion(
    input: CreateUploadedDocumentInput,
  ): Promise<{ documentId: string; version: DocumentVersionWithObjectKey }> {
    try {
      return await withTenantTransaction(
        this.prisma,
        input.tenantId,
        async (tx) => {
          let doc = await tx.policyDocument.findFirst({
            where: {
              tenantId: input.tenantId,
              policyPackId: input.policyPackId,
              title: input.title,
            },
          });

          if (!doc) {
            doc = await tx.policyDocument.create({
              data: {
                tenantId: input.tenantId,
                policyPackId: input.policyPackId,
                title: input.title,
                documentType: input.documentType,
              },
            });
          }

          const versionRow = await tx.documentVersion.create({
            data: {
              tenantId: input.tenantId,
              documentId: doc.id,
              versionLabel: input.versionLabel,
              format: input.format,
              status: DocumentStatus.UPLOADED,
              objectKey: input.objectKey,
              fileSizeBytes: input.fileSizeBytes,
              clauseCount: 0,
              effectiveDate: input.effectiveDate
                ? new Date(`${input.effectiveDate}T00:00:00Z`)
                : null,
            },
          });

          return {
            documentId: doc.id,
            version: mapDocumentVersion(versionRow),
          };
        },
        this.dbOptions,
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('Document version label already exists for this document');
      }
      throw err;
    }
  }

  public async listDocumentsByPack(
    tenantId: string,
    policyPackId: string,
  ): Promise<PolicyDocumentSummaryDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const docs = await tx.policyDocument.findMany({
          where: { policyPackId },
          include: {
            versions: {
              orderBy: { createdAt: 'desc' },
            },
          },
          orderBy: { createdAt: 'desc' },
        });

        return docs.map((doc) => ({
          id: doc.id,
          tenantId: doc.tenantId,
          policyPackId: doc.policyPackId,
          title: doc.title,
          documentType: doc.documentType as DocumentType,
          versions: doc.versions.map(mapDocumentVersion),
        }));
      },
      this.dbOptions,
    );
  }

  public async getDocumentVersion(
    tenantId: string,
    versionId: string,
  ): Promise<DocumentVersionWithObjectKey | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const row = await tx.documentVersion.findUnique({ where: { id: versionId } });
        return row ? mapDocumentVersion(row) : null;
      },
      this.dbOptions,
    );
  }

  public async updateDocumentVersionStatus(
    tenantId: string,
    versionId: string,
    update: { status: DocumentStatus; clauseCount?: number; errorMessage?: string | null },
  ): Promise<DocumentVersionDto | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const existing = await tx.documentVersion.findUnique({ where: { id: versionId } });
        if (!existing) {
          return null;
        }
        const row = await tx.documentVersion.update({
          where: { id: versionId },
          data: {
            status: update.status,
            ...(update.clauseCount !== undefined ? { clauseCount: update.clauseCount } : {}),
            ...(update.errorMessage !== undefined ? { errorMessage: update.errorMessage } : {}),
          },
        });
        return mapDocumentVersion(row);
      },
      this.dbOptions,
    );
  }

  public async saveClausesWithEmbeddings(
    tenantId: string,
    documentVersionId: string,
    clauses: ReadonlyArray<ClauseWithEmbeddingInput>,
  ): Promise<number> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.clause.deleteMany({
          where: { documentVersionId },
        });

        for (const clause of clauses) {
          const id = crypto.randomUUID();
          const vectorLiteral = formatPgVector(clause.embedding);
          await tx.$executeRaw`
            INSERT INTO "clause" (
              "id",
              "tenant_id",
              "document_version_id",
              "section_no",
              "heading",
              "body",
              "order_index",
              "embedding"
            )
            VALUES (
              ${id}::uuid,
              ${tenantId}::uuid,
              ${documentVersionId}::uuid,
              ${clause.sectionNo},
              ${clause.heading},
              ${clause.body},
              ${clause.orderIndex},
              ${vectorLiteral}::vector(384)
            )
          `;
        }

        return clauses.length;
      },
      this.dbOptions,
    );
  }

  public async listClausesByVersion(
    tenantId: string,
    documentVersionId: string,
  ): Promise<ClauseDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.clause.findMany({
          where: { documentVersionId },
          orderBy: { orderIndex: 'asc' },
          select: {
            id: true,
            tenantId: true,
            documentVersionId: true,
            sectionNo: true,
            heading: true,
            body: true,
            orderIndex: true,
          },
        });
        return rows;
      },
      this.dbOptions,
    );
  }

  public async listClausesByPack(
    tenantId: string,
    policyPackId: string,
    clauseIds?: readonly string[],
  ): Promise<ClauseDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.clause.findMany({
          where: {
            ...(clauseIds && clauseIds.length > 0 ? { id: { in: [...clauseIds] } } : {}),
            documentVersion: {
              document: {
                policyPackId,
              },
            },
          },
          orderBy: { orderIndex: 'asc' },
          select: {
            id: true,
            tenantId: true,
            documentVersionId: true,
            sectionNo: true,
            heading: true,
            body: true,
            orderIndex: true,
          },
        });
        return rows;
      },
      this.dbOptions,
    );
  }
}
