'use client';

// Analytics & Risk (UC-17, FR-9.1): GET /api/v1/analytics/kpis?from&to&teamId.

import * as React from 'react';
import type { AnalyticsKpiResponse } from '@synaprule/shared';
import { Activity, BarChart3, CircleDollarSign, ListChecks, OctagonAlert, RotateCcw, ShieldCheck } from 'lucide-react';
import { BarList } from '@/components/admin/charts';
import { DataSourcePill, EmptyState, ErrorState, PageHeader, Panel, StatStrip } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Segmented, Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { usersApi } from '@/lib/api/endpoints';
import { formatNumber, formatPercent, formatUsd } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

type Range = '7' | '30' | '90' | 'all';

const RANGE_LABEL: Record<Range, string> = {
  '7': 'last 7 days',
  '30': 'last 30 days',
  '90': 'last 90 days',
  all: 'all time',
};

const EMPTY_KPIS: AnalyticsKpiResponse = {
  adherencePercentage: 0,
  totalChecks: 0,
  flaggedChecks: 0,
  overrideRatio: 0,
  costPerResolutionUsd: 0,
  violationsByClause: [],
};

export default function AnalyticsPage() {
  const [range, setRange] = React.useState<Range>('30');
  const [teamId, setTeamId] = React.useState<string>('all');
  const teams = useResource(() => usersApi.listTeams(), []);
  const kpis = useResource<AnalyticsKpiResponse>(async () => EMPTY_KPIS, [range, teamId]);
  const k = kpis.data;
  // The API counts COMPLIANT checks for adherence and FLAGGED + ABSTAINED as flagged; the rest errored or are unfinished.
  const compliant = k ? Math.min(Math.round((k.adherencePercentage / 100) * k.totalChecks), k.totalChecks) : 0;
  const otherChecks = k ? Math.max(k.totalChecks - compliant - k.flaggedChecks, 0) : 0;
  const clauses = (k?.violationsByClause ?? []).slice().sort((a, b) => b.violationCount - a.violationCount);
  const totalViolations = clauses.reduce((sum, c) => sum + c.violationCount, 0);

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Analytics & Risk"
        meta={
          <DataSourcePill
            source="preview"
            detail="M9 Risk Intelligence & Analytics Hub backend is removed. The dashboard shell remains available with placeholder data."
          />
        }
        description="How consistently your teams follow policy, where they slip, and how often agents push back on the AI."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(teams.data ?? []).length > 0 ? (
              <Select
                aria-label="Filter by team"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="h-8 w-44"
              >
                <option value="all">All teams</option>
                {(teams.data ?? []).map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <Segmented
              label="Date range"
              value={range}
              onValueChange={setRange}
              options={[
                { value: '7', label: '7d' },
                { value: '30', label: '30d' },
                { value: '90', label: '90d' },
                { value: 'all', label: 'All' },
              ]}
            />
            <Button variant="ghost" size="icon-sm" aria-label="Refresh metrics" onClick={() => void kpis.reload()}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        }
      />

      {kpis.error ? (
        <div className="rounded-xl border bg-card shadow-panel">
          <ErrorState title="Metrics could not be loaded" message={describeApiError(kpis.error)} onRetry={() => void kpis.reload()} />
        </div>
      ) : (
        <>
          <StatStrip
            loading={kpis.loading}
            items={[
              {
                label: 'Adherence',
                icon: ShieldCheck,
                value: k ? `${k.adherencePercentage.toFixed(1)}%` : '—',
                tone: k ? (k.adherencePercentage >= 90 ? 'success' : k.adherencePercentage >= 75 ? 'warning' : 'danger') : 'default',
                hint: `Checks that passed every rule, ${RANGE_LABEL[range]}`,
              },
              { label: 'Checks run', icon: ListChecks, value: k ? formatNumber(k.totalChecks) : '—' },
              {
                label: 'Flagged',
                icon: OctagonAlert,
                value: k ? formatNumber(k.flaggedChecks) : '—',
                tone: k && k.flaggedChecks > 0 ? 'warning' : 'default',
                hint: k && k.totalChecks > 0 ? `${formatPercent(k.flaggedChecks / k.totalChecks, 1)} of checks, incl. sent for review` : undefined,
              },
              {
                label: 'Override ratio',
                icon: Activity,
                value: k ? formatPercent(k.overrideRatio, 1) : '—',
                hint: 'Share of flags agents overrode',
              },
            ]}
          />

          {kpis.initialLoading ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <Skeleton className="h-80 w-full rounded-xl" />
              <Skeleton className="h-80 w-full rounded-xl" />
            </div>
          ) : k && k.totalChecks === 0 ? (
            <div className="rounded-xl border bg-card shadow-panel">
              <EmptyState
                icon={BarChart3}
                title={`No metrics available (${RANGE_LABEL[range]})`}
                description="M9 Analytics & Risk backend module has been removed; live KPIs are currently disabled."
              />
            </div>
          ) : k ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <Panel
                title="Violations by clause"
                description={`${formatNumber(totalViolations)} violations across ${clauses.length} clauses, ${RANGE_LABEL[range]}. Train on the top items first.`}
                bodyClassName="px-5 pb-5"
              >
                {clauses.length === 0 ? (
                  <EmptyState icon={ShieldCheck} title="No clause violations" description="No flagged check in this period cited a policy clause." />
                ) : (
                  <BarList
                    label="Violations by clause"
                    format={formatNumber}
                    items={clauses.map((c) => ({
                      key: c.clauseId,
                      value: c.violationCount,
                      label: (
                        <>
                          {c.sectionNo ? <span className="tabular me-1.5 text-muted-foreground">§{c.sectionNo}</span> : null}
                          {c.heading ?? 'Untitled clause'}
                        </>
                      ),
                    }))}
                  />
                )}
              </Panel>

              <div className="space-y-6">
                <Panel title="Check outcomes" bodyClassName="space-y-4 px-5 pb-5">
                  <div
                    className="flex h-3 overflow-hidden rounded-full"
                    role="img"
                    aria-label={`${formatNumber(compliant)} compliant, ${formatNumber(k.flaggedChecks)} flagged${otherChecks ? ` and ${formatNumber(otherChecks)} other` : ''} checks`}
                  >
                    {[
                      { key: 'compliant', value: compliant, cls: 'bg-success' },
                      { key: 'flagged', value: k.flaggedChecks, cls: 'bg-warning' },
                      { key: 'other', value: otherChecks, cls: 'bg-muted-foreground/40' },
                    ]
                      .filter((seg) => seg.value > 0)
                      .map((seg, i) => (
                        <span
                          key={seg.key}
                          className={`h-full ${seg.cls} ${i > 0 ? 'border-s-2 border-card' : ''}`}
                          style={{ width: `${(seg.value / k.totalChecks) * 100}%` }}
                        />
                      ))}
                  </div>
                  <dl className={`grid gap-3 text-[13px] ${otherChecks ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                        Compliant
                      </dt>
                      <dd className="tabular mt-0.5 text-lg font-semibold">{formatNumber(compliant)}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
                        Flagged
                      </dt>
                      <dd className="tabular mt-0.5 text-lg font-semibold">{formatNumber(k.flaggedChecks)}</dd>
                    </div>
                    {otherChecks ? (
                      <div>
                        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                          Other
                        </dt>
                        <dd className="tabular mt-0.5 text-lg font-semibold">{formatNumber(otherChecks)}</dd>
                      </div>
                    ) : null}
                  </dl>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Flagged includes checks sent for human review.{otherChecks ? ' Other checks errored or have not finished.' : ''}
                  </p>
                </Panel>

                <Panel title="AI cost" bodyClassName="px-5 pb-5">
                  <p className="flex items-baseline gap-2">
                    <CircleDollarSign className="h-4 w-4 self-center text-muted-foreground" aria-hidden="true" />
                    <span className="tabular text-2xl font-semibold tracking-tight">{formatUsd(k.costPerResolutionUsd)}</span>
                    <span className="text-[13px] text-muted-foreground">per check</span>
                  </p>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    Model spend divided by checks run, {RANGE_LABEL[range]}. Rule-only checks cost nothing, so this falls as
                    more policy is captured in rules.
                  </p>
                </Panel>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
