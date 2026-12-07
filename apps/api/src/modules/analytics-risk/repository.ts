import type { PrismaClient } from '@prisma/client';
import type { ClauseViolationCountDto } from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';

export interface AnalyticsKpiFilter {
  from?: Date;
  to?: Date;
  teamId?: string;
}

export interface AnalyticsAggregatedMetrics {
  totalChecks: number;
  compliantChecks: number;
  flaggedChecks: number;
  totalFlags: number;
  overriddenFlags: number;
  totalAiCostUsd: number;
  violationsByClause: ClauseViolationCountDto[];
}

export interface AnalyticsRepository {
  getAggregatedKpiMetrics(
    tenantId: string,
    filter?: AnalyticsKpiFilter,
  ): Promise<AnalyticsAggregatedMetrics>;
}

/**
 * Read-only tenant-scoped analytics repository executing inside `withTenantTransaction`
 * so PostgreSQL `FORCE ROW LEVEL SECURITY` isolates all metrics strictly to `app.current_tenant` (`FR-9.1`, `FR-3.2`).
 */
export class PrismaAnalyticsRepository implements AnalyticsRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async getAggregatedKpiMetrics(
    tenantId: string,
    filter: AnalyticsKpiFilter = {},
  ): Promise<AnalyticsAggregatedMetrics> {
    const fromDate = filter.from ?? null;
    const toDate = filter.to ?? null;
    const teamUuid = filter.teamId ?? null;

    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const [checkSummary] = await tx.$queryRaw<
          Array<{
            total_checks: number;
            compliant_checks: number;
            flagged_checks: number;
          }>
        >`
          SELECT
            COUNT(*)::int AS total_checks,
            COUNT(*) FILTER (WHERE cc.status = 'COMPLIANT')::int AS compliant_checks,
            COUNT(*) FILTER (WHERE cc.status IN ('FLAGGED', 'ABSTAINED'))::int AS flagged_checks
          FROM coaching_check cc
          JOIN submission s ON s.id = cc.submission_id
          JOIN users u ON u.id = s.user_id
          WHERE (${fromDate}::timestamptz IS NULL OR cc.created_at >= ${fromDate}::timestamptz)
            AND (${toDate}::timestamptz IS NULL OR cc.created_at <= ${toDate}::timestamptz)
            AND (${teamUuid}::uuid IS NULL OR u.team_id = ${teamUuid}::uuid)
        `;

        const [flagSummary] = await tx.$queryRaw<
          Array<{
            total_flags: number;
            overridden_flags: number;
          }>
        >`
          SELECT
            COUNT(*)::int AS total_flags,
            COUNT(*) FILTER (
              WHERE f.overridden_at IS NOT NULL
                 OR f.status IN ('OVERRIDDEN', 'OVERRIDDEN_AND_REJECTED')
            )::int AS overridden_flags
          FROM flag f
          JOIN coaching_check cc ON cc.id = f.coaching_check_id
          JOIN submission s ON s.id = cc.submission_id
          JOIN users u ON u.id = s.user_id
          WHERE (${fromDate}::timestamptz IS NULL OR cc.created_at >= ${fromDate}::timestamptz)
            AND (${toDate}::timestamptz IS NULL OR cc.created_at <= ${toDate}::timestamptz)
            AND (${teamUuid}::uuid IS NULL OR u.team_id = ${teamUuid}::uuid)
        `;

        const clauseRows = await tx.$queryRaw<
          Array<{
            clause_id: string;
            section_no: string | null;
            heading: string | null;
            violation_count: number;
          }>
        >`
          SELECT
            c.id::text AS clause_id,
            c.section_no,
            c.heading,
            COUNT(DISTINCT f.id)::int AS violation_count
          FROM citation ci
          JOIN flag f ON f.id = ci.flag_id
          JOIN coaching_check cc ON cc.id = f.coaching_check_id
          JOIN submission s ON s.id = cc.submission_id
          JOIN users u ON u.id = s.user_id
          JOIN clause c ON c.id = ci.clause_id
          WHERE (${fromDate}::timestamptz IS NULL OR cc.created_at >= ${fromDate}::timestamptz)
            AND (${toDate}::timestamptz IS NULL OR cc.created_at <= ${toDate}::timestamptz)
            AND (${teamUuid}::uuid IS NULL OR u.team_id = ${teamUuid}::uuid)
          GROUP BY c.id, c.section_no, c.heading
          ORDER BY violation_count DESC, c.section_no ASC NULLS LAST
        `;

        const [aiCostRow] = await tx.$queryRaw<Array<{ total_cost_usd: number }>>`
          SELECT COALESCE(SUM(cost_usd), 0)::float8 AS total_cost_usd
          FROM ai_usage_log
          WHERE (${fromDate}::timestamptz IS NULL OR created_at >= ${fromDate}::timestamptz)
            AND (${toDate}::timestamptz IS NULL OR created_at <= ${toDate}::timestamptz)
        `;

        return {
          totalChecks: Number(checkSummary?.total_checks ?? 0),
          compliantChecks: Number(checkSummary?.compliant_checks ?? 0),
          flaggedChecks: Number(checkSummary?.flagged_checks ?? 0),
          totalFlags: Number(flagSummary?.total_flags ?? 0),
          overriddenFlags: Number(flagSummary?.overridden_flags ?? 0),
          totalAiCostUsd: Number(aiCostRow?.total_cost_usd ?? 0),
          violationsByClause: clauseRows.map((row) => ({
            clauseId: row.clause_id,
            sectionNo: row.section_no,
            heading: row.heading,
            violationCount: Number(row.violation_count),
          })),
        };
      },
      this.dbOptions,
    );
  }
}
