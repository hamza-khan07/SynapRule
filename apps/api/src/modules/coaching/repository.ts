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

export interface OversightFlagRecord {
  flagId: string;
  tenantId: string;
  coachingCheckId: string;
  submissionId: string;
  submissionOwnerId: string;
  severity: Severity;
  status: FlagStatus;
  reason: string;
  nonOverridable: boolean;
  overrideJustification: string | null;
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
  getFlagForOversight?(tenantId: string, flagId: string): Promise<OversightFlagRecord | null>;
  updateFlagOverrideOutcome?(
    tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
      justification: string;
      actorUserId: string;
      overriddenAt: Date;
    },
  ): Promise<void>;
  applyVerdictOutcome?(
    tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
    },
  ): Promise<void>;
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

  public async getFlagForOversight(
    tenantId: string,
    flagId: string,
  ): Promise<OversightFlagRecord | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const row = await tx.flag.findUnique({
          where: { id: flagId },
          include: {
            coachingCheck: {
              select: {
                submissionId: true,
                submission: {
                  select: {
                    userId: true,
                  },
                },
              },
            },
          },
        });
        if (!row) {
          return null;
        }
        return {
          flagId: row.id,
          tenantId: row.tenantId,
          coachingCheckId: row.coachingCheckId,
          submissionId: row.coachingCheck.submissionId,
          submissionOwnerId: row.coachingCheck.submission.userId,
          severity: row.severity as Severity,
          status: row.status as FlagStatus,
          reason: row.reason,
          nonOverridable: row.nonOverridable,
          overrideJustification: row.overrideJustification,
        };
      },
      this.dbOptions,
    );
  }

  public async updateFlagOverrideOutcome(
    tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
      justification: string;
      actorUserId: string;
      overriddenAt: Date;
    },
  ): Promise<void> {
    await withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.flag.update({
          where: { id: input.flagId },
          data: {
            status: input.flagStatus,
            overrideJustification: input.justification,
            overriddenById: input.actorUserId,
            overriddenAt: input.overriddenAt,
          },
        });
        await tx.submission.update({
          where: { id: input.submissionId },
          data: { status: input.submissionStatus },
        });
      },
      this.dbOptions,
    );
  }

  public async applyVerdictOutcome(
    tenantId: string,
    input: {
      flagId: string;
      submissionId: string;
      flagStatus: FlagStatus;
      submissionStatus: SubmissionStatus;
    },
  ): Promise<void> {
    await withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.flag.update({
          where: { id: input.flagId },
          data: { status: input.flagStatus },
        });
        await tx.submission.update({
          where: { id: input.submissionId },
          data: { status: input.submissionStatus },
        });
      },
      this.dbOptions,
    );
  }
}
