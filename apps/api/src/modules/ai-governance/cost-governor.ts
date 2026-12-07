import type { PrismaClient } from '@prisma/client';
import { LlmProviderType, ModelTier, UuidSchema, type AiUsageLogDto } from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { AppError, NotFoundError } from '../../shared/errors/app-error.js';

export interface TenantBudgetLimits {
  budgetDailyUsd: number;
  budgetMonthlyUsd: number;
}

export interface TenantSpendSummary {
  dailySpentUsd: number;
  monthlySpentUsd: number;
}

export interface TenantGovernanceConfig extends TenantBudgetLimits {
  confidenceThreshold: number;
  dataSovereign: boolean;
  providerOrder: LlmProviderType[];
}

export interface RecordAiUsageInput {
  tenantId: string;
  modelTier: ModelTier;
  provider: LlmProviderType | null;
  modelName: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface BudgetCheckResult {
  allowed: boolean;
  reason?: 'DAILY_CEILING_EXCEEDED' | 'MONTHLY_CEILING_EXCEEDED';
  dailyLimitUsd: number;
  dailySpentUsd: number;
  dailyRemainingUsd: number;
  monthlyLimitUsd: number;
  monthlySpentUsd: number;
  monthlyRemainingUsd: number;
}

export interface CostGovernorRepository {
  getTenantBudgetAndSpend(
    tenantId: string,
    dayStartUtc: Date,
    monthStartUtc: Date,
  ): Promise<{ limits: TenantBudgetLimits; spend: TenantSpendSummary } | null>;
  getTenantGovernanceConfig?(tenantId: string): Promise<TenantGovernanceConfig | null>;
  insertUsageLog(input: RecordAiUsageInput): Promise<AiUsageLogDto>;
}

/**
 * Prisma-backed CostGovernor repository executing tenant-scoped queries inside
 * `withTenantTransaction` (`FORCE ROW LEVEL SECURITY` on `ai_usage_log`).
 */
export class PrismaCostGovernorRepository implements CostGovernorRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async getTenantBudgetAndSpend(
    tenantId: string,
    dayStartUtc: Date,
    monthStartUtc: Date,
  ): Promise<{ limits: TenantBudgetLimits; spend: TenantSpendSummary } | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { budgetDaily: true, budgetMonthly: true },
        });
        if (!tenant) {
          return null;
        }

        const [dailyAgg, monthlyAgg] = await Promise.all([
          tx.aiUsageLog.aggregate({
            where: {
              tenantId,
              createdAt: { gte: dayStartUtc },
            },
            _sum: { costUsd: true },
          }),
          tx.aiUsageLog.aggregate({
            where: {
              tenantId,
              createdAt: { gte: monthStartUtc },
            },
            _sum: { costUsd: true },
          }),
        ]);

        return {
          limits: {
            budgetDailyUsd: Number(tenant.budgetDaily),
            budgetMonthlyUsd: Number(tenant.budgetMonthly),
          },
          spend: {
            dailySpentUsd: Number(dailyAgg._sum.costUsd ?? 0),
            monthlySpentUsd: Number(monthlyAgg._sum.costUsd ?? 0),
          },
        };
      },
      this.dbOptions,
    );
  }

  public async getTenantGovernanceConfig(tenantId: string): Promise<TenantGovernanceConfig | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: {
            budgetDaily: true,
            budgetMonthly: true,
            confidenceThreshold: true,
            dataSovereign: true,
            providerOrder: true,
          },
        });
        if (!tenant) {
          return null;
        }

        const providerOrder = tenant.providerOrder
          .map((item) => item.toUpperCase())
          .filter(
            (item): item is LlmProviderType =>
              item === LlmProviderType.OLLAMA || item === LlmProviderType.CLOUD,
          );

        return {
          budgetDailyUsd: Number(tenant.budgetDaily),
          budgetMonthlyUsd: Number(tenant.budgetMonthly),
          confidenceThreshold: Number(tenant.confidenceThreshold),
          dataSovereign: tenant.dataSovereign,
          providerOrder:
            providerOrder.length > 0
              ? providerOrder
              : [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
        };
      },
      this.dbOptions,
    );
  }

  public async insertUsageLog(input: RecordAiUsageInput): Promise<AiUsageLogDto> {
    return withTenantTransaction(
      this.prisma,
      input.tenantId,
      async (tx) => {
        const row = await tx.aiUsageLog.create({
          data: {
            tenantId: input.tenantId,
            modelTier: input.modelTier,
            provider: input.provider,
            modelName: input.modelName,
            promptTokens: input.promptTokens,
            completionTokens: input.completionTokens,
            costUsd: input.costUsd,
            latencyMs: input.latencyMs,
          },
        });

        return {
          id: row.id,
          tenantId: row.tenantId,
          modelTier: row.modelTier as ModelTier,
          provider: row.provider as LlmProviderType | null,
          modelName: row.modelName,
          promptTokens: row.promptTokens,
          completionTokens: row.completionTokens,
          costUsd: Number(row.costUsd),
          latencyMs: row.latencyMs,
          createdAt: row.createdAt.toISOString(),
        };
      },
      this.dbOptions,
    );
  }
}

export interface CostGovernorOptions {
  repository: CostGovernorRepository;
  now?: () => Date;
}

function getUtcDayStart(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0),
  );
}

function getUtcMonthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Enforces daily and monthly tenant AI spend ceilings and logs usage (`FR-4.2`).
 */
export class CostGovernor {
  private readonly now: () => Date;

  constructor(private readonly options: CostGovernorOptions) {
    this.now = options.now ?? (() => new Date());
  }

  public async checkBudget(
    tenantIdInput: string,
    estimatedCostUsd = 0,
  ): Promise<BudgetCheckResult> {
    const tenantId = UuidSchema.parse(tenantIdInput);
    const current = this.now();
    const dayStartUtc = getUtcDayStart(current);
    const monthStartUtc = getUtcMonthStart(current);

    const record = await this.options.repository.getTenantBudgetAndSpend(
      tenantId,
      dayStartUtc,
      monthStartUtc,
    );
    if (!record) {
      throw new NotFoundError('Tenant not found for AI budget check');
    }

    const { limits, spend } = record;
    const projectedDaily = roundUsd(spend.dailySpentUsd + Math.max(0, estimatedCostUsd));
    const projectedMonthly = roundUsd(spend.monthlySpentUsd + Math.max(0, estimatedCostUsd));

    const dailyRemainingUsd = roundUsd(Math.max(0, limits.budgetDailyUsd - spend.dailySpentUsd));
    const monthlyRemainingUsd = roundUsd(
      Math.max(0, limits.budgetMonthlyUsd - spend.monthlySpentUsd),
    );

    if (estimatedCostUsd > 0 && projectedDaily > limits.budgetDailyUsd) {
      return {
        allowed: false,
        reason: 'DAILY_CEILING_EXCEEDED',
        dailyLimitUsd: limits.budgetDailyUsd,
        dailySpentUsd: spend.dailySpentUsd,
        dailyRemainingUsd,
        monthlyLimitUsd: limits.budgetMonthlyUsd,
        monthlySpentUsd: spend.monthlySpentUsd,
        monthlyRemainingUsd,
      };
    }

    if (estimatedCostUsd > 0 && projectedMonthly > limits.budgetMonthlyUsd) {
      return {
        allowed: false,
        reason: 'MONTHLY_CEILING_EXCEEDED',
        dailyLimitUsd: limits.budgetDailyUsd,
        dailySpentUsd: spend.dailySpentUsd,
        dailyRemainingUsd,
        monthlyLimitUsd: limits.budgetMonthlyUsd,
        monthlySpentUsd: spend.monthlySpentUsd,
        monthlyRemainingUsd,
      };
    }

    // Even for zero-cost checks, mark disallowed if ceiling is already strictly exceeded
    if (spend.dailySpentUsd > limits.budgetDailyUsd) {
      return {
        allowed: false,
        reason: 'DAILY_CEILING_EXCEEDED',
        dailyLimitUsd: limits.budgetDailyUsd,
        dailySpentUsd: spend.dailySpentUsd,
        dailyRemainingUsd,
        monthlyLimitUsd: limits.budgetMonthlyUsd,
        monthlySpentUsd: spend.monthlySpentUsd,
        monthlyRemainingUsd,
      };
    }

    if (spend.monthlySpentUsd > limits.budgetMonthlyUsd) {
      return {
        allowed: false,
        reason: 'MONTHLY_CEILING_EXCEEDED',
        dailyLimitUsd: limits.budgetDailyUsd,
        dailySpentUsd: spend.dailySpentUsd,
        dailyRemainingUsd,
        monthlyLimitUsd: limits.budgetMonthlyUsd,
        monthlySpentUsd: spend.monthlySpentUsd,
        monthlyRemainingUsd,
      };
    }

    return {
      allowed: true,
      dailyLimitUsd: limits.budgetDailyUsd,
      dailySpentUsd: spend.dailySpentUsd,
      dailyRemainingUsd,
      monthlyLimitUsd: limits.budgetMonthlyUsd,
      monthlySpentUsd: spend.monthlySpentUsd,
      monthlyRemainingUsd,
    };
  }

  public async assertBudget(
    tenantIdInput: string,
    estimatedCostUsd = 0,
  ): Promise<BudgetCheckResult> {
    const check = await this.checkBudget(tenantIdInput, estimatedCostUsd);
    if (!check.allowed) {
      throw new AppError({
        statusCode: 429,
        code: check.reason ?? 'AI_BUDGET_EXCEEDED',
        message: `Tenant AI budget ceiling reached (${check.reason})`,
        details: {
          dailyLimitUsd: check.dailyLimitUsd,
          dailySpentUsd: check.dailySpentUsd,
          monthlyLimitUsd: check.monthlyLimitUsd,
          monthlySpentUsd: check.monthlySpentUsd,
        },
      });
    }
    return check;
  }

  public async getGovernanceConfig(tenantIdInput: string): Promise<TenantGovernanceConfig> {
    const tenantId = UuidSchema.parse(tenantIdInput);
    if (this.options.repository.getTenantGovernanceConfig) {
      const config = await this.options.repository.getTenantGovernanceConfig(tenantId);
      if (!config) {
        throw new NotFoundError('Tenant not found for AI governance config');
      }
      return config;
    }

    const current = this.now();
    const record = await this.options.repository.getTenantBudgetAndSpend(
      tenantId,
      getUtcDayStart(current),
      getUtcMonthStart(current),
    );
    if (!record) {
      throw new NotFoundError('Tenant not found for AI governance config');
    }

    return {
      ...record.limits,
      confidenceThreshold: 0.7,
      dataSovereign: false,
      providerOrder: [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
    };
  }

  public async recordUsage(input: RecordAiUsageInput): Promise<AiUsageLogDto> {
    const tenantId = UuidSchema.parse(input.tenantId);
    return this.options.repository.insertUsageLog({
      ...input,
      tenantId,
      promptTokens: Math.max(0, Math.trunc(input.promptTokens)),
      completionTokens: Math.max(0, Math.trunc(input.completionTokens)),
      costUsd: Math.max(0, input.costUsd),
      latencyMs: Math.max(0, Math.trunc(input.latencyMs)),
    });
  }
}
