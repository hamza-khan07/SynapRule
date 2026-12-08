import { Prisma, type PrismaClient } from '@prisma/client';
import {
  CheckStatus,
  FlagStatus,
  Language,
  ModelTier,
  Severity,
  SubmissionStatus,
  type CitationDto,
  type CoachingCheckResponse,
  type CoachingCheckSummaryDto,
  type FlagDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';

export interface SaveCitationInput {
  clauseId: string;
  documentTitle: string;
  sectionNo: string | null;
  excerpt: string;
  similarityScore: number;
}

export interface SaveFlagInput {
  ruleId: string | null;
  fieldName: string | null;
  severity: Severity;
  status: FlagStatus;
  reason: string;
  nonOverridable: boolean;
  confidence: number;
  citations: SaveCitationInput[];
}

export interface SaveCoachingCheckInput {
  tenantId: string;
  userId: string;
  policyPackId: string | null;
  taskType: string;
  fields: Record<string, unknown>;
  language: Language;
  idempotencyKey?: string;
  submissionStatus: SubmissionStatus;
  checkStatus: CheckStatus;
  tierUsed: ModelTier;
  confidence: number;
  abstained: boolean;
  suggestions: string[];
  flags: SaveFlagInput[];
  advisoryNotice: string;
}

export interface CoachingRepository {
  findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    buildAdvisoryNotice: (language: Language) => string,
  ): Promise<CoachingCheckResponse | null>;
  getCheckById(
    tenantId: string,
    checkId: string,
    buildAdvisoryNotice: (language: Language) => string,
  ): Promise<CoachingCheckResponse | null>;
  saveCheckResult(input: SaveCoachingCheckInput): Promise<CoachingCheckResponse>;
  listChecks?(
    tenantId: string,
    options: { userId?: string; limit?: number },
  ): Promise<CoachingCheckSummaryDto[]>;
}

function mapFlagRow(row: {
  id: string;
  ruleId: string | null;
  fieldName: string | null;
  severity: string;
  status: string;
  reason: string;
  nonOverridable: boolean;
  confidence: number;
  citations: Array<{
    clauseId: string;
    excerpt: string;
    similarityScore: number;
    clause: {
      sectionNo: string | null;
      documentVersion: {
        document: {
          title: string;
        };
      };
    };
  }>;
}): FlagDto {
  const citations: CitationDto[] = row.citations.map((c) => ({
    clauseId: c.clauseId,
    documentTitle: c.clause.documentVersion.document.title,
    sectionNo: c.clause.sectionNo,
    excerpt: c.excerpt,
    similarityScore: c.similarityScore,
  }));

  return {
    id: row.id,
    ruleId: row.ruleId,
    fieldName: row.fieldName,
    severity: row.severity as Severity,
    status: row.status as FlagStatus,
    reason: row.reason,
    nonOverridable: row.nonOverridable,
    confidence: row.confidence,
    citations,
  };
}

const CHECK_INCLUDE = {
  submission: true,
  flags: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      citations: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          clause: {
            select: {
              sectionNo: true,
              documentVersion: {
                select: {
                  document: {
                    select: {
                      title: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

/**
 * Prisma repository for `submission`, `coaching_check`, `flag`, and `citation`
 * executing inside `withTenantTransaction` (`FORCE ROW LEVEL SECURITY`).
 */
export class PrismaCoachingRepository implements CoachingRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
    buildAdvisoryNotice: (language: Language) => string,
  ): Promise<CoachingCheckResponse | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const submission = await tx.submission.findFirst({
          where: { idempotencyKey },
          select: { id: true },
        });
        if (!submission) {
          return null;
        }

        const check = await tx.coachingCheck.findFirst({
          where: { submissionId: submission.id },
          orderBy: { createdAt: 'desc' },
          include: CHECK_INCLUDE,
        });
        if (!check) {
          return null;
        }

        const lang = (check.submission.language as Language) ?? Language.EN;
        const suggestions = Array.isArray(check.suggestions)
          ? check.suggestions.filter((s): s is string => typeof s === 'string')
          : [];

        return {
          submissionId: check.submissionId,
          checkId: check.id,
          submissionStatus: check.submission.status as SubmissionStatus,
          checkStatus: check.status as CheckStatus,
          tierUsed: check.tierUsed as ModelTier,
          confidence: check.confidence,
          abstained: check.abstained,
          advisoryNotice: buildAdvisoryNotice(lang),
          flags: check.flags.map((f) => mapFlagRow(f)),
          suggestions,
          createdAt: check.createdAt.toISOString(),
        };
      },
      this.dbOptions,
    );
  }

  public async getCheckById(
    tenantId: string,
    checkId: string,
    buildAdvisoryNotice: (language: Language) => string,
  ): Promise<CoachingCheckResponse | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const check = await tx.coachingCheck.findUnique({
          where: { id: checkId },
          include: CHECK_INCLUDE,
        });
        if (!check) {
          return null;
        }

        const lang = (check.submission.language as Language) ?? Language.EN;
        const suggestions = Array.isArray(check.suggestions)
          ? check.suggestions.filter((s): s is string => typeof s === 'string')
          : [];

        return {
          submissionId: check.submissionId,
          checkId: check.id,
          submissionStatus: check.submission.status as SubmissionStatus,
          checkStatus: check.status as CheckStatus,
          tierUsed: check.tierUsed as ModelTier,
          confidence: check.confidence,
          abstained: check.abstained,
          advisoryNotice: buildAdvisoryNotice(lang),
          flags: check.flags.map((f) => mapFlagRow(f)),
          suggestions,
          createdAt: check.createdAt.toISOString(),
        };
      },
      this.dbOptions,
    );
  }

  public async saveCheckResult(input: SaveCoachingCheckInput): Promise<CoachingCheckResponse> {
    return withTenantTransaction(
      this.prisma,
      input.tenantId,
      async (tx) => {
        const submission = await tx.submission.create({
          data: {
            tenantId: input.tenantId,
            userId: input.userId,
            policyPackId: input.policyPackId,
            taskType: input.taskType,
            fields: input.fields as Prisma.InputJsonValue,
            language: input.language,
            status: input.submissionStatus,
            ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
          },
        });

        const check = await tx.coachingCheck.create({
          data: {
            tenantId: input.tenantId,
            submissionId: submission.id,
            status: input.checkStatus,
            tierUsed: input.tierUsed,
            confidence: input.confidence,
            abstained: input.abstained,
            suggestions: input.suggestions as Prisma.InputJsonValue,
          },
        });

        const flagDtos: FlagDto[] = [];
        for (const flagInput of input.flags) {
          const flagRow = await tx.flag.create({
            data: {
              tenantId: input.tenantId,
              coachingCheckId: check.id,
              ruleId: flagInput.ruleId,
              fieldName: flagInput.fieldName,
              severity: flagInput.severity,
              status: flagInput.status,
              reason: flagInput.reason,
              nonOverridable: flagInput.nonOverridable,
              confidence: flagInput.confidence,
            },
          });

          const citations: CitationDto[] = [];
          for (const cit of flagInput.citations) {
            await tx.citation.create({
              data: {
                tenantId: input.tenantId,
                flagId: flagRow.id,
                clauseId: cit.clauseId,
                excerpt: cit.excerpt,
                similarityScore: cit.similarityScore,
              },
            });
            citations.push({
              clauseId: cit.clauseId,
              documentTitle: cit.documentTitle,
              sectionNo: cit.sectionNo,
              excerpt: cit.excerpt,
              similarityScore: cit.similarityScore,
            });
          }

          flagDtos.push({
            id: flagRow.id,
            ruleId: flagRow.ruleId,
            fieldName: flagRow.fieldName,
            severity: flagRow.severity as Severity,
            status: flagRow.status as FlagStatus,
            reason: flagRow.reason,
            nonOverridable: flagRow.nonOverridable,
            confidence: flagRow.confidence,
            citations,
          });
        }

        return {
          submissionId: submission.id,
          checkId: check.id,
          submissionStatus: submission.status as SubmissionStatus,
          checkStatus: check.status as CheckStatus,
          tierUsed: check.tierUsed as ModelTier,
          confidence: check.confidence,
          abstained: check.abstained,
          advisoryNotice: input.advisoryNotice,
          flags: flagDtos,
          suggestions: input.suggestions,
          createdAt: check.createdAt.toISOString(),
        };
      },
      this.dbOptions,
    );
  }

  public async listChecks(
    tenantId: string,
    options: { userId?: string; limit?: number } = {},
  ): Promise<CoachingCheckSummaryDto[]> {
    const take = Math.min(100, Math.max(1, options.limit ?? 20));
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.coachingCheck.findMany({
          where: options.userId ? { submission: { userId: options.userId } } : undefined,
          orderBy: { createdAt: 'desc' },
          take,
          include: {
            submission: {
              select: {
                id: true,
                taskType: true,
                status: true,
              },
            },
            _count: {
              select: { flags: true },
            },
          },
        });

        return rows.map((row) => ({
          checkId: row.id,
          submissionId: row.submissionId,
          taskType: row.submission.taskType,
          submissionStatus: row.submission.status as SubmissionStatus,
          checkStatus: row.status as CheckStatus,
          tierUsed: row.tierUsed as ModelTier,
          confidence: row.confidence,
          abstained: row.abstained,
          flagCount: row._count.flags,
          createdAt: row.createdAt.toISOString(),
        }));
      },
      this.dbOptions,
    );
  }
}
