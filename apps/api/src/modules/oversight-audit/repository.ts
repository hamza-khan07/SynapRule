import { Prisma, type PrismaClient } from '@prisma/client';
import {
  CaseStatus,
  FeedbackLabel,
  Severity,
  VerdictDecision,
  type EscalationCaseDto,
  type VerdictDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { ConflictError } from '../../shared/errors/app-error.js';

export interface CreateEscalationCaseInput {
  tenantId: string;
  flagId: string;
  submissionId: string;
  severity: Severity;
  level: number;
  assigneeId: string | null;
  slaDueAt: Date;
}

export interface ListEscalationCasesFilter {
  status?: CaseStatus;
  severity?: Severity;
  assigneeId?: string;
}

export interface RecordSignedVerdictInput {
  tenantId: string;
  caseId: string;
  reviewerId: string;
  decision: VerdictDecision;
  reason: string;
  feedbackLabel: FeedbackLabel | null;
  signedAt: Date;
}

export interface OversightRepository {
  createEscalationCase(input: CreateEscalationCaseInput): Promise<EscalationCaseDto>;
  listEscalationCases(
    tenantId: string,
    filters?: ListEscalationCasesFilter,
  ): Promise<EscalationCaseDto[]>;
  getEscalationCaseById(tenantId: string, caseId: string): Promise<EscalationCaseDto | null>;
  recordSignedVerdict(
    input: RecordSignedVerdictInput,
  ): Promise<{ updatedCase: EscalationCaseDto; verdict: VerdictDto } | null>;
}

interface RawVerdictRow {
  id: string;
  tenantId: string;
  caseId: string;
  reviewerId: string;
  decision: string;
  reason: string;
  feedbackLabel: string | null;
  signedAt: Date;
}

interface RawCaseRow {
  id: string;
  tenantId: string;
  flagId: string;
  submissionId: string;
  severity: string;
  status: string;
  level: number;
  assigneeId: string | null;
  slaDueAt: Date;
  createdAt: Date;
  updatedAt: Date;
  verdict: RawVerdictRow | null;
}

function mapVerdict(row: RawVerdictRow): VerdictDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    caseId: row.caseId,
    reviewerId: row.reviewerId,
    decision: row.decision as VerdictDecision,
    reason: row.reason,
    feedbackLabel: row.feedbackLabel ? (row.feedbackLabel as FeedbackLabel) : null,
    signedAt: row.signedAt.toISOString(),
  };
}

function mapEscalationCase(row: RawCaseRow): EscalationCaseDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    flagId: row.flagId,
    submissionId: row.submissionId,
    severity: row.severity as Severity,
    status: row.status as CaseStatus,
    level: row.level,
    assigneeId: row.assigneeId,
    slaDueAt: row.slaDueAt.toISOString(),
    verdict: row.verdict ? mapVerdict(row.verdict) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/**
 * Prisma repository for `escalation_case` and `verdict` (`FORCE RLS` via `withTenantTransaction`).
 */
export class PrismaOversightRepository implements OversightRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async createEscalationCase(input: CreateEscalationCaseInput): Promise<EscalationCaseDto> {
    try {
      return await withTenantTransaction(
        this.prisma,
        input.tenantId,
        async (tx) => {
          const created = await tx.escalationCase.create({
            data: {
              tenantId: input.tenantId,
              flagId: input.flagId,
              submissionId: input.submissionId,
              severity: input.severity,
              status: CaseStatus.OPEN,
              level: input.level,
              assigneeId: input.assigneeId,
              slaDueAt: input.slaDueAt,
            },
            include: { verdict: true },
          });
          return mapEscalationCase(created as RawCaseRow);
        },
        this.dbOptions,
      );
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError('An unresolved escalation case already exists for this flag');
      }
      throw err;
    }
  }

  public async listEscalationCases(
    tenantId: string,
    filters: ListEscalationCasesFilter = {},
  ): Promise<EscalationCaseDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.escalationCase.findMany({
          where: {
            ...(filters.status ? { status: filters.status } : {}),
            ...(filters.severity ? { severity: filters.severity } : {}),
            ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
          },
          orderBy: { slaDueAt: 'asc' },
          include: { verdict: true },
        });
        return rows.map((row) => mapEscalationCase(row as RawCaseRow));
      },
      this.dbOptions,
    );
  }

  public async getEscalationCaseById(
    tenantId: string,
    caseId: string,
  ): Promise<EscalationCaseDto | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const row = await tx.escalationCase.findUnique({
          where: { id: caseId },
          include: { verdict: true },
        });
        return row ? mapEscalationCase(row as RawCaseRow) : null;
      },
      this.dbOptions,
    );
  }

  public async recordSignedVerdict(
    input: RecordSignedVerdictInput,
  ): Promise<{ updatedCase: EscalationCaseDto; verdict: VerdictDto } | null> {
    return withTenantTransaction(
      this.prisma,
      input.tenantId,
      async (tx) => {
        const existing = await tx.escalationCase.findUnique({
          where: { id: input.caseId },
          include: { verdict: true },
        });
        if (!existing) {
          return null;
        }
        if (
          existing.verdict !== null ||
          existing.status === CaseStatus.RESOLVED ||
          existing.status === CaseStatus.CLOSED
        ) {
          throw new ConflictError('Escalation case already has a signed reviewer verdict');
        }

        const verdictRow = await tx.verdict.create({
          data: {
            tenantId: input.tenantId,
            caseId: input.caseId,
            reviewerId: input.reviewerId,
            decision: input.decision,
            reason: input.reason,
            feedbackLabel: input.feedbackLabel,
            signedAt: input.signedAt,
          },
        });

        const updated = await tx.escalationCase.update({
          where: { id: input.caseId },
          data: { status: CaseStatus.RESOLVED },
          include: { verdict: true },
        });

        return {
          updatedCase: mapEscalationCase(updated as RawCaseRow),
          verdict: mapVerdict(verdictRow as RawVerdictRow),
        };
      },
      this.dbOptions,
    );
  }
}
