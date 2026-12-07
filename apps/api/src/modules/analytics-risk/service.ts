import {
  AnalyticsKpiResponseSchema,
  type AnalyticsKpiQuery,
  type AnalyticsKpiResponse,
} from '@synaprule/shared';
import { BadRequestError } from '../../shared/errors/app-error.js';
import type { AnalyticsKpiFilter, AnalyticsRepository } from './repository.js';

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Compliance Analytics & Risk KPI Service (`FR-9.1`, `UC-17`).
 */
export class AnalyticsRiskService {
  constructor(private readonly repository: AnalyticsRepository) {}

  public async getKpis(
    tenantId: string,
    query: AnalyticsKpiQuery = {},
  ): Promise<AnalyticsKpiResponse> {
    const filter: AnalyticsKpiFilter = {};
    if (query.from) {
      filter.from = new Date(query.from);
    }
    if (query.to) {
      filter.to = new Date(query.to);
    }
    if (filter.from && filter.to && filter.to.getTime() < filter.from.getTime()) {
      throw new BadRequestError('Query parameter `to` must be on or after `from`');
    }
    if (query.teamId) {
      filter.teamId = query.teamId;
    }

    const metrics = await this.repository.getAggregatedKpiMetrics(tenantId, filter);

    const adherencePercentage =
      metrics.totalChecks === 0
        ? 0
        : Math.min(
            100,
            Math.max(0, roundTo((metrics.compliantChecks / metrics.totalChecks) * 100, 2)),
          );

    const overrideRatio =
      metrics.totalFlags === 0
        ? 0
        : Math.min(1, Math.max(0, roundTo(metrics.overriddenFlags / metrics.totalFlags, 4)));

    const costPerResolutionUsd =
      metrics.totalChecks === 0
        ? 0
        : Math.max(0, roundTo(metrics.totalAiCostUsd / metrics.totalChecks, 6));

    const sortedClauses = [...metrics.violationsByClause].sort(
      (a, b) => b.violationCount - a.violationCount,
    );

    return AnalyticsKpiResponseSchema.parse({
      adherencePercentage,
      totalChecks: metrics.totalChecks,
      flaggedChecks: metrics.flaggedChecks,
      overrideRatio,
      costPerResolutionUsd,
      violationsByClause: sortedClauses,
    });
  }
}
