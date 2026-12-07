'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  Building2,
  CheckCircle2,
  ChevronRight,
  FileUp,
  Gauge,
  ListChecks,
  OctagonAlert,
  PauseCircle,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  UserPlus,
  Workflow,
} from 'lucide-react';
import { BarList } from '@/components/admin/charts';
import { EmptyState, ErrorState, PageHeader, Panel, StatStrip } from '@/components/admin/page';
import { StatusBadge } from '@/components/admin/status-badge';
import { TenantMonogram } from '@/components/admin/tenants/monogram';
import { useSession } from '@/components/shell/session-context';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { analyticsApi, policiesApi, rulesApi, tenantsApi } from '@/lib/api/endpoints';
import { formatDate, formatNumber, formatPercent, formatRelative, formatUsd, humanizeEnum } from '@/lib/format';
import { tenantDisplayStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function OverviewPage() {
  const { user, isSuperAdmin } = useSession();
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={
          isSuperAdmin
            ? 'Tenants, their status and the health of the platform.'
            : 'Compliance adherence, what is being flagged, and the state of your rules and policies.'
        }
      />
      {isSuperAdmin ? <PlatformOverview /> : <TenantOverview />}
    </section>
  );
}

/* ----------------------------------------------------------------------------
 * Platform super admin
 * ------------------------------------------------------------------------- */

function PlatformOverview() {
  const { user } = useSession();
  const tenants = useResource(() => tenantsApi.list(), []);
  const items = React.useMemo(() => (tenants.data ?? []).filter((t) => t.id !== user.tenantId), [tenants.data, user.tenantId]);
  const active = items.filter((t) => t.status === 'ACTIVE').length;
  const recent = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const sectors = new Set(items.map((t) => t.sector)).size;

  return (
    <>
      {tenants.error ? (
        <ErrorState message={describeApiError(tenants.error)} onRetry={() => void tenants.reload()} />
      ) : (
        <StatStrip
          loading={tenants.initialLoading}
          items={[
            { label: 'Customer tenants', icon: Building2, value: formatNumber(items.length), hint: 'Excludes the platform workspace' },
            { label: 'Active', icon: CheckCircle2, value: formatNumber(active), tone: 'success' },
            { label: 'Suspended', icon: PauseCircle, value: formatNumber(items.length - active), tone: items.length - active > 0 ? 'danger' : 'muted' },
            { label: 'Sectors served', icon: Scale, value: formatNumber(sectors) },
          ]}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title="Recently added tenants"
          actions={
            <Link href="/super-admin/tenants" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
              All tenants <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          {tenants.initialLoading ? (
            <ListSkeleton />
          ) : recent.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No tenants yet"
              description="Create the first customer organization to start onboarding its administrators."
              action={
                <Link href="/super-admin/tenants?create=1" className={buttonVariants()}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> New tenant
                </Link>
              }
            />
          ) : (
            <ul className="divide-y border-t">
              {recent.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/admin/governance?tenant=${t.id}`}
                    className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                  >
                    <TenantMonogram name={t.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{t.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {humanizeEnum(t.sector)}, {t.domain}
                      </p>
                    </div>
                    <span className="hidden text-xs text-muted-foreground sm:block">Added {formatDate(t.createdAt)}</span>
                    <StatusBadge status={tenantDisplayStatus(t.status)} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-6">
          <HealthPanel />
          <QuickActions
            actions={[
              { href: '/super-admin/tenants?create=1', label: 'Create a tenant', icon: Building2 },
              { href: '/admin/users', label: 'Review administrators', icon: UserPlus },
              { href: '/admin/governance', label: 'Adjust AI governance', icon: Gauge },
            ]}
          />
        </div>
      </div>
    </>
  );
}

/* ----------------------------------------------------------------------------
 * Tenant admin
 * ------------------------------------------------------------------------- */

function TenantOverview() {
  const kpis = useResource(() => analyticsApi.kpis(), []);
  const rules = useResource(() => rulesApi.list(), []);
  const packs = useResource(() => policiesApi.listPacks(), []);

  const activeRules = (rules.data ?? []).filter((r) => r.activeVersion).length;
  const draftRules = (rules.data ?? []).length - activeRules;
  const blockingRules = (rules.data ?? []).filter((r) => r.activeVersion?.nonOverridable).length;
  const k = kpis.data;
  const topClauses = (k?.violationsByClause ?? []).slice().sort((a, b) => b.violationCount - a.violationCount).slice(0, 6);

  return (
    <>
      {kpis.error ? (
        <ErrorState title="Compliance metrics are unavailable" message={describeApiError(kpis.error)} onRetry={() => void kpis.reload()} />
      ) : (
        <StatStrip
          loading={kpis.initialLoading}
          items={[
            {
              label: 'Adherence',
              icon: ShieldCheck,
              value: k ? `${k.adherencePercentage.toFixed(1)}%` : '—',
              hint: 'Checks with no violation',
            },
            { label: 'Checks run', icon: ListChecks, value: k ? formatNumber(k.totalChecks) : '—' },
            {
              label: 'Flagged',
              icon: OctagonAlert,
              value: k ? formatNumber(k.flaggedChecks) : '—',
              tone: k && k.flaggedChecks > 0 ? 'warning' : 'default',
            },
            {
              label: 'Override ratio',
              icon: Activity,
              value: k ? formatPercent(k.overrideRatio, 1) : '—',
              hint: k ? `Cost per resolution ${formatUsd(k.costPerResolutionUsd)}` : undefined,
            },
          ]}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title="Most violated clauses"
          description="Policy clauses cited most often by flagged checks."
          bodyClassName="px-5 pb-5"
        >
          {kpis.initialLoading ? (
            <div className="space-y-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : topClauses.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={k && k.totalChecks > 0 ? 'No clause violations' : 'No checks yet'}
              description={
                k && k.totalChecks > 0
                  ? 'Every check so far has passed the active rules.'
                  : 'Violations appear here once agents start submitting work for compliance checks.'
              }
            />
          ) : (
            <BarList
              label="Violations by clause"
              format={formatNumber}
              items={topClauses.map((c) => ({
                key: c.clauseId,
                value: c.violationCount,
                label: (
                  <>
                    {c.sectionNo ? <span className="tabular mr-1.5 text-muted-foreground">§{c.sectionNo}</span> : null}
                    {c.heading ?? 'Untitled clause'}
                  </>
                ),
              }))}
            />
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="Rules and policies" bodyClassName="px-5 pb-5">
            {rules.initialLoading || packs.initialLoading ? (
              <Skeleton className="h-28 w-full" />
            ) : rules.error || packs.error ? (
              <p className="text-[13px] text-danger">{describeApiError(rules.error ?? packs.error)}</p>
            ) : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <Figure label="Active rules" value={activeRules} href="/admin/rules" />
                <Figure label="Drafts and inactive" value={draftRules} href="/admin/rules" />
                <Figure label="Blocking rules" value={blockingRules} href="/admin/rules" />
                <Figure label="Policy packs" value={(packs.data ?? []).length} href="/admin/policies" />
              </dl>
            )}
          </Panel>
          <QuickActions
            actions={[
              { href: '/admin/policies?upload=1', label: 'Upload a policy document', icon: FileUp },
              { href: '/admin/rules/new', label: 'Create a rule', icon: Workflow },
              { href: '/admin/users', label: 'Manage users', icon: UserPlus },
              { href: '/admin/governance', label: 'Adjust AI governance', icon: Gauge },
            ]}
          />
          <HealthPanel />
        </div>
      </div>
    </>
  );
}

/* ----------------------------------------------------------------------------
 * Shared pieces
 * ------------------------------------------------------------------------- */

function Figure({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <Link href={href} className="tabular text-xl font-semibold tracking-tight hover:text-primary">
          {formatNumber(value)}
        </Link>
      </dd>
    </div>
  );
}

function QuickActions({
  actions,
}: {
  actions: Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
}) {
  return (
    <Panel title="Quick actions">
      <ul className="border-t">
        {actions.map(({ href, label, icon: Icon }) => (
          <li key={href} className="border-b last:border-b-0">
            <Link
              href={href}
              className="group flex items-center gap-3 px-5 py-2.5 text-[13px] font-medium transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
            >
              <Icon className="h-4 w-4 text-muted-foreground group-hover:text-primary" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function HealthPanel() {
  const health = useResource(() => analyticsApi.health(), []);
  const ok = health.data?.status === 'ok' && health.data.database !== 'down';
  return (
    <Panel
      title="Service health"
      actions={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Check service health again"
          onClick={() => void health.reload()}
          disabled={health.loading}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', health.loading && 'animate-spin')} aria-hidden="true" />
        </Button>
      }
      bodyClassName="px-5 pb-5"
    >
      {health.initialLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : health.error ? (
        <p className="flex items-center gap-2 text-[13px] font-medium text-danger">
          <OctagonAlert className="h-4 w-4" aria-hidden="true" />
          Not healthy: {describeApiError(health.error)}
        </p>
      ) : health.data ? (
        <dl className="space-y-2 text-[13px]">
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">API</dt>
            <dd className={cn('flex items-center gap-1.5 font-medium', ok ? 'text-success' : 'text-warning')}>
              {ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}
              {ok ? 'Operational' : humanizeEnum(health.data.status)}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Database</dt>
            <dd className="font-medium">{humanizeEnum(health.data.database)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Checked</dt>
            <dd className="text-muted-foreground">{formatRelative(health.data.timestamp)}</dd>
          </div>
        </dl>
      ) : null}
    </Panel>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-px border-t">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-5 py-3">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}
