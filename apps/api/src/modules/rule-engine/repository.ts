import { Prisma, type PrismaClient } from '@prisma/client';
import {
  RuleStatus,
  Severity,
  type EvaluatableRule,
  type JsonLogicRule,
  type RuleDto,
  type RuleVersionDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/app-error.js';

export interface ListRulesFilter {
  policyPackId?: string;
  taskType?: string;
  status?: RuleStatus;
}

export interface CreateRuleRecordInput {
  tenantId: string;
  policyPackId: string;
  name: string;
  description: string | null;
  taskType: string;
  severity: Severity;
  nonOverridable: boolean;
  message: string;
  logic: JsonLogicRule;
  citedClauseIds: string[];
  createdById: string | null;
}

export interface CreateRuleVersionRecordInput {
  tenantId: string;
  ruleId: string;
  name?: string;
  description?: string | null;
  taskType?: string;
  severity: Severity;
  nonOverridable: boolean;
  message: string;
  logic: JsonLogicRule;
  citedClauseIds: string[];
  createdById: string | null;
}

export interface ActivateRuleVersionResult {
  rule: RuleDto;
  activatedVersion: RuleVersionDto;
  supersededVersionId: string | null;
}

export interface RollbackRuleVersionResult {
  rule: RuleDto;
  fromVersionId: string;
  toVersion: RuleVersionDto;
}

export interface RuleEngineRepository {
  listRules(tenantId: string, filters?: ListRulesFilter): Promise<RuleDto[]>;
  getRuleById(tenantId: string, ruleId: string): Promise<RuleDto | null>;
  listRuleVersions(tenantId: string, ruleId: string): Promise<RuleVersionDto[]>;
  createRule(input: CreateRuleRecordInput): Promise<RuleDto>;
  createRuleVersion(input: CreateRuleVersionRecordInput): Promise<RuleDto | null>;
  activateRuleVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
  ): Promise<ActivateRuleVersionResult | null>;
  rollbackRuleVersion(
    tenantId: string,
    ruleId: string,
    targetVersionId: string,
  ): Promise<RollbackRuleVersionResult | null>;
  deleteRule(tenantId: string, ruleId: string): Promise<boolean>;
  listActiveEvaluatableRules(tenantId: string, taskType?: string): Promise<EvaluatableRule[]>;
}

interface RawRuleVersionRow {
  id: string;
  tenantId: string;
  ruleId: string;
  versionNumber: number;
  status: string;
  severity: string;
  nonOverridable: boolean;
  message: string;
  logic: Prisma.JsonValue;
  createdAt: Date;
  ruleClauses: Array<{ clauseId: string }>;
}

interface RawRuleRow {
  id: string;
  tenantId: string;
  policyPackId: string;
  name: string;
  description: string | null;
  taskType: string;
  activeVersionId: string | null;
  createdAt: Date;
  updatedAt: Date;
  versions: RawRuleVersionRow[];
}

function mapRuleVersion(row: RawRuleVersionRow): RuleVersionDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    ruleId: row.ruleId,
    versionNumber: row.versionNumber,
    status: row.status as RuleStatus,
    severity: row.severity as Severity,
    nonOverridable: row.nonOverridable,
    message: row.message,
    logic: row.logic as unknown as JsonLogicRule,
    citedClauseIds: row.ruleClauses.map((rc) => rc.clauseId),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapRule(row: RawRuleRow): RuleDto {
  const sortedVersions = [...row.versions].sort((a, b) => b.versionNumber - a.versionNumber);
  const latestRaw = sortedVersions[0];
  if (!latestRaw) {
    throw new NotFoundError('Rule has no versions');
  }
  const activeRaw = row.activeVersionId
    ? (sortedVersions.find((v) => v.id === row.activeVersionId) ?? null)
    : null;

  return {
    id: row.id,
    tenantId: row.tenantId,
    policyPackId: row.policyPackId,
    name: row.name,
    description: row.description,
    taskType: row.taskType,
    activeVersion: activeRaw ? mapRuleVersion(activeRaw) : null,
    latestVersion: mapRuleVersion(latestRaw),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const RULE_INCLUDE = {
  versions: {
    orderBy: { versionNumber: 'desc' as const },
    include: {
      ruleClauses: {
        select: { clauseId: true },
        orderBy: { createdAt: 'asc' as const },
      },
    },
  },
};

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/**
 * Prisma repository for `rule`, `rule_version`, and `rule_clause` (`FORCE RLS` via `withTenantTransaction`).
 */
export class PrismaRuleEngineRepository implements RuleEngineRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async listRules(tenantId: string, filters: ListRulesFilter = {}): Promise<RuleDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.rule.findMany({
          where: {
            ...(filters.policyPackId ? { policyPackId: filters.policyPackId } : {}),
            ...(filters.taskType ? { taskType: filters.taskType } : {}),
            ...(filters.status
              ? {
                  versions: {
                    some: { status: filters.status },
                  },
                }
              : {}),
          },
          orderBy: { updatedAt: 'desc' },
          include: RULE_INCLUDE,
        });

        return rows.map((row) => mapRule(row as RawRuleRow));
      },
      this.dbOptions,
    );
  }

  public async getRuleById(tenantId: string, ruleId: string): Promise<RuleDto | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const row = await tx.rule.findUnique({
          where: { id: ruleId },
          include: RULE_INCLUDE,
        });
        return row ? mapRule(row as RawRuleRow) : null;
      },
      this.dbOptions,
    );
  }

  public async listRuleVersions(tenantId: string, ruleId: string): Promise<RuleVersionDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rule = await tx.rule.findUnique({
          where: { id: ruleId },
          select: { id: true },
        });
        if (!rule) {
          throw new NotFoundError('Compliance rule not found');
        }

        const versions = await tx.ruleVersion.findMany({
          where: { ruleId },
          orderBy: { versionNumber: 'desc' },
          include: {
            ruleClauses: {
              select: { clauseId: true },
              orderBy: { createdAt: 'asc' },
            },
          },
        });

        return versions.map((v) => mapRuleVersion(v as RawRuleVersionRow));
      },
      this.dbOptions,
    );
  }

  public async createRule(input: CreateRuleRecordInput): Promise<RuleDto> {
    try {
      return await withTenantTransaction(
        this.prisma,
        input.tenantId,
        async (tx) => {
          const rule = await tx.rule.create({
            data: {
              tenantId: input.tenantId,
              policyPackId: input.policyPackId,
              name: input.name,
              description: input.description,
              taskType: input.taskType,
            },
          });

          const version = await tx.ruleVersion.create({
            data: {
              tenantId: input.tenantId,
              ruleId: rule.id,
              versionNumber: 1,
              status: RuleStatus.DRAFT,
              severity: input.severity,
              nonOverridable: input.nonOverridable,
              message: input.message,
              logic: input.logic as Prisma.InputJsonValue,
              createdById: input.createdById,
            },
          });

          if (input.citedClauseIds.length > 0) {
            await tx.ruleClause.createMany({
              data: Array.from(new Set(input.citedClauseIds)).map((clauseId) => ({
                tenantId: input.tenantId,
                ruleVersionId: version.id,
                clauseId,
              })),
            });
          }

          const full = await tx.rule.findUniqueOrThrow({
            where: { id: rule.id },
            include: RULE_INCLUDE,
          });
          return mapRule(full as RawRuleRow);
        },
        this.dbOptions,
      );
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError('A compliance rule with conflicting version already exists');
      }
      throw err;
    }
  }

  public async createRuleVersion(input: CreateRuleVersionRecordInput): Promise<RuleDto | null> {
    try {
      return await withTenantTransaction(
        this.prisma,
        input.tenantId,
        async (tx) => {
          const existing = await tx.rule.findUnique({
            where: { id: input.ruleId },
            include: {
              versions: {
                orderBy: { versionNumber: 'desc' },
                take: 1,
              },
            },
          });
          if (!existing) {
            return null;
          }

          const nextVersionNumber = (existing.versions[0]?.versionNumber ?? 0) + 1;

          await tx.rule.update({
            where: { id: input.ruleId },
            data: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.description !== undefined ? { description: input.description } : {}),
              ...(input.taskType !== undefined ? { taskType: input.taskType } : {}),
            },
          });

          const version = await tx.ruleVersion.create({
            data: {
              tenantId: input.tenantId,
              ruleId: input.ruleId,
              versionNumber: nextVersionNumber,
              status: RuleStatus.DRAFT,
              severity: input.severity,
              nonOverridable: input.nonOverridable,
              message: input.message,
              logic: input.logic as Prisma.InputJsonValue,
              createdById: input.createdById,
            },
          });

          if (input.citedClauseIds.length > 0) {
            await tx.ruleClause.createMany({
              data: Array.from(new Set(input.citedClauseIds)).map((clauseId) => ({
                tenantId: input.tenantId,
                ruleVersionId: version.id,
                clauseId,
              })),
            });
          }

          const full = await tx.rule.findUniqueOrThrow({
            where: { id: input.ruleId },
            include: RULE_INCLUDE,
          });
          return mapRule(full as RawRuleRow);
        },
        this.dbOptions,
      );
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictError('Concurrent rule version conflict; retry');
      }
      throw err;
    }
  }

  public async activateRuleVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
  ): Promise<ActivateRuleVersionResult | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rule = await tx.rule.findUnique({
          where: { id: ruleId },
        });
        if (!rule) {
          return null;
        }

        const targetVersion = await tx.ruleVersion.findFirst({
          where: { id: versionId, ruleId },
        });
        if (!targetVersion) {
          throw new NotFoundError('Target rule version not found');
        }
        if (targetVersion.status === RuleStatus.ARCHIVED) {
          throw new BadRequestError(
            'Archived rule versions cannot be activated',
            undefined,
            'RULE_VERSION_ARCHIVED',
          );
        }

        const supersededVersionId =
          rule.activeVersionId && rule.activeVersionId !== targetVersion.id
            ? rule.activeVersionId
            : null;

        await tx.ruleVersion.updateMany({
          where: {
            ruleId,
            status: RuleStatus.ACTIVE,
            id: { not: targetVersion.id },
          },
          data: { status: RuleStatus.SUPERSEDED },
        });

        await tx.ruleVersion.update({
          where: { id: targetVersion.id },
          data: { status: RuleStatus.ACTIVE },
        });

        await tx.rule.update({
          where: { id: ruleId },
          data: { activeVersionId: targetVersion.id },
        });

        const full = await tx.rule.findUniqueOrThrow({
          where: { id: ruleId },
          include: RULE_INCLUDE,
        });
        const mappedRule = mapRule(full as RawRuleRow);
        if (!mappedRule.activeVersion) {
          throw new NotFoundError('Activated rule version missing');
        }

        return {
          rule: mappedRule,
          activatedVersion: mappedRule.activeVersion,
          supersededVersionId,
        };
      },
      this.dbOptions,
    );
  }

  public async rollbackRuleVersion(
    tenantId: string,
    ruleId: string,
    targetVersionId: string,
  ): Promise<RollbackRuleVersionResult | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rule = await tx.rule.findUnique({
          where: { id: ruleId },
        });
        if (!rule) {
          return null;
        }

        if (!rule.activeVersionId) {
          throw new BadRequestError(
            'Rule does not have an active version to roll back from',
            undefined,
            'NO_ACTIVE_RULE_VERSION',
          );
        }
        if (rule.activeVersionId === targetVersionId) {
          throw new BadRequestError(
            'Target rule version is already active',
            undefined,
            'RULE_VERSION_ALREADY_ACTIVE',
          );
        }

        const targetVersion = await tx.ruleVersion.findFirst({
          where: { id: targetVersionId, ruleId },
        });
        if (!targetVersion) {
          throw new NotFoundError('Rollback target rule version not found');
        }
        if (targetVersion.status === RuleStatus.ARCHIVED) {
          throw new BadRequestError(
            'Cannot roll back to an archived rule version',
            undefined,
            'RULE_VERSION_ARCHIVED',
          );
        }

        const fromVersionId = rule.activeVersionId;

        await tx.ruleVersion.updateMany({
          where: {
            ruleId,
            status: RuleStatus.ACTIVE,
            id: { not: targetVersion.id },
          },
          data: { status: RuleStatus.SUPERSEDED },
        });

        await tx.ruleVersion.update({
          where: { id: targetVersion.id },
          data: { status: RuleStatus.ACTIVE },
        });

        await tx.rule.update({
          where: { id: ruleId },
          data: { activeVersionId: targetVersion.id },
        });

        const full = await tx.rule.findUniqueOrThrow({
          where: { id: ruleId },
          include: RULE_INCLUDE,
        });
        const mappedRule = mapRule(full as RawRuleRow);
        if (!mappedRule.activeVersion) {
          throw new NotFoundError('Rolled-back rule version missing');
        }

        return {
          rule: mappedRule,
          fromVersionId,
          toVersion: mappedRule.activeVersion,
        };
      },
      this.dbOptions,
    );
  }

  public async deleteRule(tenantId: string, ruleId: string): Promise<boolean> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const deleted = await tx.rule.deleteMany({
          where: { id: ruleId },
        });
        return deleted.count > 0;
      },
      this.dbOptions,
    );
  }

  public async listActiveEvaluatableRules(
    tenantId: string,
    taskType?: string,
  ): Promise<EvaluatableRule[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rules = await tx.rule.findMany({
          where: {
            activeVersionId: { not: null },
            ...(taskType ? { taskType } : {}),
          },
          include: RULE_INCLUDE,
        });

        const evaluatable: EvaluatableRule[] = [];
        for (const row of rules) {
          const active = row.versions.find((v) => v.id === row.activeVersionId);
          if (!active || active.status !== RuleStatus.ACTIVE) {
            continue;
          }
          evaluatable.push({
            ruleId: row.id,
            ruleVersionId: active.id,
            name: row.name,
            logic: active.logic as unknown as JsonLogicRule,
            severity: active.severity as Severity,
            message: active.message,
            nonOverridable: active.nonOverridable,
            citedClauseIds: active.ruleClauses.map((rc) => rc.clauseId),
          });
        }
        return evaluatable;
      },
      this.dbOptions,
    );
  }
}
