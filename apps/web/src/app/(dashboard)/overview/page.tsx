'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  FileUp,
  Gauge,
  ListChecks,
  OctagonAlert,
  FileStack,
  PencilLine,
  PauseCircle,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  UserPlus,
  Workflow,
} from 'lucide-react';
import { AreaChart, BarList, SegmentBar, type AreaDatum } from '@/components/admin/charts';
import { EmptyState, ErrorState, Panel, StatStrip } from '@/components/admin/page';
import { SynapseField } from '@/components/shell/logo';
import { StatusBadge } from '@/components/admin/status-badge';
import { TenantMonogram } from '@/components/admin/tenants/monogram';
import { useSession } from '@/components/shell/session-context';
import type { Severity, TenantDto } from '@synaprule/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { analyticsApi, policiesApi, rulesApi, tenantsApi } from '@/lib/api/endpoints';
import { formatDate, formatNumber, formatRelative, humanizeEnum } from '@/lib/format';
import { useLanguage } from '@/lib/i18n';
import { SEVERITY_META, tenantDisplayStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

function greetingKey(): 'overview.greeting.morning' | 'overview.greeting.afternoon' | 'overview.greeting.evening' {
  const h = new Date().getHours();
  if (h < 12) return 'overview.greeting.morning';
  if (h < 18) return 'overview.greeting.afternoon';
  return 'overview.greeting.evening';
}

export default function OverviewPage() {
  const { user, isSuperAdmin } = useSession();
  const { t, htmlLang } = useLanguage();
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;
  const today = new Date().toLocaleDateString(htmlLang, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <Hero
        eyebrow={today}
        title={t(greetingKey(), { name: firstName })}
        description={isSuperAdmin ? t('overview.platformDesc') : t('overview.tenantDesc')}
        actions={
          isSuperAdmin ? (
            <>
              <Link href="/super-admin/tenants?create=1" className={buttonVariants()}>
                <Plus className="h-4 w-4" aria-hidden="true" /> {t('shell.action.addTenant')}
              </Link>
              <Link href="/admin/governance" className={buttonVariants({ variant: 'outline' })}>
                <Gauge className="h-4 w-4" aria-hidden="true" /> {t('nav.ai-governance')}
              </Link>
            </>
          ) : (
            <>
              <Link href="/admin/policies?upload=1" className={buttonVariants()}>
                <FileUp className="h-4 w-4" aria-hidden="true" /> {t('shell.action.uploadPolicy')}
              </Link>
              <Link href="/admin/rules/new" className={buttonVariants({ variant: 'outline' })}>
                <Workflow className="h-4 w-4" aria-hidden="true" /> {t('shell.action.createRule')}
              </Link>
            </>
          )
        }
      />
      {isSuperAdmin ? <PlatformOverview /> : <TenantOverview />}
    </section>
  );
}

/** The dashboard's one bold moment: brand mesh surface with the synapse field drifting behind. */
function Hero({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions: React.ReactNode;
}) {
  return (
    <div className="hero-surface relative overflow-hidden rounded-2xl border shadow-panel">
      <SynapseField className="pointer-events-none absolute inset-y-0 end-0 hidden h-full w-[62%] opacity-80 md:block rtl:-scale-x-100 [mask-image:linear-gradient(to_right,transparent,black_35%)] rtl:[mask-image:linear-gradient(to_left,transparent,black_35%)]" />
      <div className="relative max-w-xl px-6 py-7 sm:px-8 sm:py-9">
        <p className="text-[13px] font-medium text-muted-foreground">{eyebrow}</p>
        <h1 id="page-heading" className="mt-1.5 text-[28px] font-semibold leading-9 tracking-[-0.03em] sm:text-[32px] sm:leading-10">
          {title}
        </h1>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{description}</p>
        <div className="mt-6 flex flex-wrap gap-2">{actions}</div>
      </div>
    </div>
  );
}

const MONTH_FMT = (lang: string) => new Intl.DateTimeFormat(lang, { month: 'short' });
const MONTH_LONG_FMT = (lang: string) => new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' });

/** Cumulative tenant count at the end of each of the last `months` months. */
function tenantGrowth(items: TenantDto[], lang: string, months = 6): AreaDatum[] {
  const now = new Date();
  const short = MONTH_FMT(lang);
  const long = MONTH_LONG_FMT(lang);
  return Array.from({ length: months }, (_, i) => {
    const monthStart = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1);
    const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
    const value = items.filter((t) => new Date(t.createdAt) < monthEnd).length;
    return { label: long.format(monthStart), tick: short.format(monthStart), value };
  });
}

/* ----------------------------------------------------------------------------
 * Platform super admin
 * ------------------------------------------------------------------------- */

function PlatformOverview() {
  const { user } = useSession();
  const { t, htmlLang } = useLanguage();
  const tenants = useResource(() => tenantsApi.list(), []);
  const items = React.useMemo(() => (tenants.data ?? []).filter((t) => t.id !== user.tenantId), [tenants.data, user.tenantId]);
  const active = items.filter((t) => t.status === 'ACTIVE').length;
  const suspended = items.length - active;
  const recent = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const sectorCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.sector, (counts.get(item.sector) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const growth = React.useMemo(() => tenantGrowth(items, htmlLang), [items, htmlLang]);

  return (
    <>
      {tenants.error ? (
        <ErrorState message={describeApiError(tenants.error)} onRetry={() => void tenants.reload()} />
      ) : (
        <StatStrip
          loading={tenants.initialLoading}
          items={[
            { label: t('overview.customerTenants'), icon: Building2, value: formatNumber(items.length) },
            { label: t('overview.active'), icon: CheckCircle2, value: formatNumber(active), tone: 'success' },
            { label: t('overview.suspended'), icon: PauseCircle, value: formatNumber(suspended), tone: suspended > 0 ? 'danger' : 'muted' },
            { label: t('overview.sectorsServed'), icon: Scale, value: formatNumber(sectorCounts.length) },
          ]}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title={t('overview.tenantGrowth')} description={t('overview.tenantGrowthDesc')} bodyClassName="px-5 pb-5">
          {tenants.initialLoading ? <Skeleton className="h-[200px] w-full" /> : <AreaChart data={growth} title={t('overview.tenantGrowth')} format={formatNumber} />}
        </Panel>
        <Panel title={t('overview.statusMix')} bodyClassName="space-y-6 px-5 pb-5">
          {tenants.initialLoading ? (
            <Skeleton className="h-[200px] w-full" />
          ) : (
            <>
              <SegmentBar
                label={t('overview.statusMix')}
                format={formatNumber}
                segments={[
                  { key: 'active', label: t('overview.active'), value: active, tone: 'success' },
                  { key: 'suspended', label: t('overview.suspended'), value: suspended, tone: 'danger' },
                ]}
              />
              <div className="border-t pt-5">
                <p className="mb-3 text-[13px] font-medium">{t('overview.bySector')}</p>
                {sectorCounts.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">—</p>
                ) : (
                  <BarList
                    label={t('overview.bySector')}
                    format={formatNumber}
                    items={sectorCounts.map(([sector, count]) => ({ key: sector, label: humanizeEnum(sector), value: count }))}
                  />
                )}
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title={t('overview.recentTenants')}
          actions={
            <Link href="/super-admin/tenants" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
              {t('overview.allTenants')} <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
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
                  <Plus className="h-4 w-4" aria-hidden="true" /> {t('overview.newTenant')}
                </Link>
              }
            />
          ) : (
            <ul className="divide-y border-t">
              {recent.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/admin/governance?tenant=${t.id}`}
                    className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none"
                  >
                    <TenantMonogram name={t.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{t.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {humanizeEnum(t.sector)}, {t.domain}
                      </p>
                    </div>
                    <span className="hidden whitespace-nowrap text-xs text-muted-foreground xl:block">Added {formatDate(t.createdAt)}</span>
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
              { href: '/super-admin/tenants?create=1', label: t('shell.action.addTenant'), icon: Building2 },
              { href: '/admin/users', label: t('nav.users-roles'), icon: UserPlus },
              { href: '/admin/governance', label: t('nav.ai-governance'), icon: Gauge },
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
  const { t } = useLanguage();
  const rules = useResource(() => rulesApi.list(), []);
  const packs = useResource(() => policiesApi.listPacks(), []);
  const kpis = useResource(() => analyticsApi.kpis(), []);
  const topClauses = (kpis.data?.violationsByClause ?? [])
    .slice()
    .sort((a, b) => b.violationCount - a.violationCount)
    .slice(0, 6);
  const hasChecks = (kpis.data?.totalChecks ?? 0) > 0;

  const ruleItems = rules.data ?? [];
  const activeRules = ruleItems.filter((r) => r.activeVersion).length;
  const draftRules = ruleItems.length - activeRules;
  const blockingRules = ruleItems.filter((r) => r.activeVersion?.nonOverridable).length;
  const loading = rules.initialLoading || packs.initialLoading;
  const error = rules.error ?? packs.error;

  const bySeverity = React.useMemo(() => {
    const counts = new Map<Severity, number>();
    for (const rule of ruleItems) {
      if (!rule.activeVersion) continue;
      const sev = rule.activeVersion.severity;
      counts.set(sev, (counts.get(sev) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => SEVERITY_META[b[0]].rank - SEVERITY_META[a[0]].rank);
  }, [ruleItems]);

  return (
    <>
      {error ? (
        <ErrorState
          message={describeApiError(error)}
          onRetry={() => {
            void rules.reload();
            void packs.reload();
          }}
        />
      ) : (
        <StatStrip
          loading={loading}
          items={[
            { label: t('overview.activeRules'), icon: ShieldCheck, value: formatNumber(activeRules), tone: 'success' },
            { label: t('overview.draftRules'), icon: PencilLine, value: formatNumber(draftRules) },
            { label: t('overview.blockingRules'), icon: OctagonAlert, value: formatNumber(blockingRules), tone: blockingRules > 0 ? 'warning' : 'muted' },
            { label: t('overview.policyPacks'), icon: FileStack, value: formatNumber((packs.data ?? []).length) },
          ]}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title={t('overview.ruleCoverage')}
          description={t('overview.ruleCoverageDesc')}
          actions={
            <Link href="/admin/rules" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
              {t('nav.rules-studio')} <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
            </Link>
          }
          bodyClassName="px-5 pb-5"
        >
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <div className="grid gap-8 md:grid-cols-2">
              <SegmentBar
                label={t('overview.ruleCoverage')}
                format={formatNumber}
                segments={[
                  { key: 'active', label: t('overview.activeRules'), value: activeRules, tone: 'brand' },
                  { key: 'draft', label: t('overview.draftRules'), value: draftRules, tone: 'neutral' },
                ]}
              />
              <div>
                <p className="mb-3 text-[13px] font-medium">{t('overview.bySeverity')}</p>
                {bySeverity.length === 0 ? (
                  <p className="text-[13px] leading-5 text-muted-foreground">{t('overview.noActiveRules')}</p>
                ) : (
                  <BarList
                    label={t('overview.bySeverity')}
                    format={formatNumber}
                    items={bySeverity.map(([sev, count]) => ({ key: sev, label: SEVERITY_META[sev].label, value: count }))}
                  />
                )}
              </div>
            </div>
          )}
        </Panel>

        <QuickActions
          actions={[
            { href: '/admin/policies?upload=1', label: t('shell.action.uploadPolicy'), icon: FileUp },
            { href: '/admin/rules/new', label: t('shell.action.createRule'), icon: Workflow },
            { href: '/admin/users', label: t('nav.users-roles'), icon: UserPlus },
            { href: '/admin/governance', label: t('nav.ai-governance'), icon: Gauge },
          ]}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title={t('overview.mostViolatedClauses')}
          description={t('overview.mostViolatedClausesDesc')}
          bodyClassName="px-5 pb-5"
        >
          {kpis.initialLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : kpis.error ? (
            <ErrorState message={describeApiError(kpis.error)} onRetry={() => void kpis.reload()} />
          ) : topClauses.length === 0 ? (
            <EmptyState
              icon={hasChecks ? CheckCircle2 : ListChecks}
              title={t(hasChecks ? 'overview.noViolationsTitle' : 'overview.noChecksTitle')}
              description={t(hasChecks ? 'overview.noViolationsDesc' : 'overview.noChecksDesc')}
              className="py-10"
            />
          ) : (
            <BarList
              label={t('overview.mostViolatedClauses')}
              format={formatNumber}
              items={topClauses.map((c) => ({
                key: c.clauseId,
                value: c.violationCount,
                label: (
                  <>
                    {c.sectionNo ? <span className="tabular me-1.5 text-muted-foreground">§{c.sectionNo}</span> : null}
                    {c.heading ?? t('overview.untitledClause')}
                  </>
                ),
              }))}
            />
          )}
        </Panel>
        <HealthPanel />
      </div>
    </>
  );
}

/* ----------------------------------------------------------------------------
 * Shared pieces
 * ------------------------------------------------------------------------- */

function QuickActions({
  actions,
}: {
  actions: Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
}) {
  const { t } = useLanguage();
  return (
    <Panel title={t('overview.quickActions')}>
      <ul className="border-t">
        {actions.map(({ href, label, icon: Icon }) => (
          <li key={href} className="border-b last:border-b-0">
            <Link
              href={href}
              className="group flex items-center gap-3 px-5 py-2.5 text-[13px] font-medium transition-colors hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-panel transition-colors group-hover:border-primary/30 group-hover:text-primary">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="flex-1">{label}</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function HealthPanel() {
  const { t } = useLanguage();
  const health = useResource(() => analyticsApi.health(), []);
  const ok = health.data?.status === 'ok' && health.data.database !== 'down';
  return (
    <Panel
      title={t('overview.serviceHealth')}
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
              <span className="relative flex h-2 w-2" aria-hidden="true">
                {ok ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50" /> : null}
                <span className={cn('relative inline-flex h-2 w-2 rounded-full', ok ? 'bg-success' : 'bg-warning')} />
              </span>
              {ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}
              {ok ? t('overview.operational') : humanizeEnum(health.data.status)}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">{t('overview.database')}</dt>
            <dd className="font-medium">{humanizeEnum(health.data.database)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">{t('overview.checked')}</dt>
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
