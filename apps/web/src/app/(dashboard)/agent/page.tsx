'use client';

// Agent Home (SRDS Table 3.14): entry points to coaching, the active-rule checklist, and
// checks run in this browser. Rules are live (GET /api/v1/rules); recent checks are local (G-12).

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardCheck, History, Lock, MessageSquareText } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader, Panel } from '@/components/admin/page';
import { SeverityBadge } from '@/components/admin/status-badge';
import { useSession } from '@/components/shell/session-context';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { coachingApi, rulesApi } from '@/lib/api/endpoints';
import { formatRelative } from '@/lib/format';
import { useLanguage } from '@/lib/i18n';
import type { RecentCheck } from '@/lib/recent-checks';
import { SEVERITY_META } from '@/lib/status';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

const CHECKLIST_LIMIT = 6;

export default function AgentHomePage() {
  const { user } = useSession();
  const { t, dir, htmlLang } = useLanguage();
  const rules = useResource(() => rulesApi.list(), []);
  const checks = useResource(() => coachingApi.listChecks({ mine: true, limit: 8 }), [user.id]);
  const recent: RecentCheck[] = checks.data ?? [];

  const active = React.useMemo(
    () =>
      (rules.data ?? [])
        .filter((r) => r.activeVersion)
        .sort(
          (a, b) =>
            SEVERITY_META[b.activeVersion!.severity].rank - SEVERITY_META[a.activeVersion!.severity].rank ||
            a.name.localeCompare(b.name),
        ),
    [rules.data],
  );
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;

  return (
    <section aria-labelledby="page-heading" className="space-y-6" lang={htmlLang} dir={dir}>
      <PageHeader title={t('agent.greeting', { name: firstName })} description={t('agent.subtitle')} />

      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <Link
          href="/coaching/submit"
          className="bg-brand-gradient group relative overflow-hidden rounded-2xl p-6 text-white shadow-glow transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 hover:-translate-y-0.5"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_120%_at_100%_0%,rgb(255_255_255/0.22),transparent_55%)]" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-16 -end-10 h-48 w-48 rounded-full border border-white/15" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 -end-20 h-72 w-72 rounded-full border border-white/10" />
          <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="relative mt-4 text-lg font-semibold">{t('agent.check.title')}</h2>
          <p className="relative mt-1 max-w-md text-sm leading-6 text-white/80">{t('agent.check.body')}</p>
          <span className="relative mt-5 inline-flex items-center gap-1.5 text-sm font-medium">
            {t('agent.check.cta')}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" aria-hidden="true" />
          </span>
        </Link>
        <Link
          href="/coaching/ask"
          className="group rounded-2xl border bg-card p-6 shadow-panel transition-[transform,box-shadow,border-color] hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 hover:-translate-y-0.5 hover:shadow-raised"
        >
          <span className="module-tile flex h-10 w-10 items-center justify-center rounded-xl" style={{ ['--tile-h' as string]: 266 }}>
            <MessageSquareText className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-semibold">{t('agent.ask.title')}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{t('agent.ask.body')}</p>
          <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
            {t('agent.ask.cta')}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" aria-hidden="true" />
          </span>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title={t('agent.checklist.title')} description={t('agent.checklist.subtitle')}>
          {rules.initialLoading ? (
            <div className="space-y-3 px-5 pb-5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : rules.error ? (
            <ErrorState message={describeApiError(rules.error)} onRetry={() => void rules.reload()} />
          ) : active.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title={t('agent.checklist.empty')} />
          ) : (
            <ul className="divide-y border-t">
              {active.slice(0, CHECKLIST_LIMIT).map((rule) => (
                <li key={rule.id} className="flex items-start gap-3 px-5 py-3.5">
                  <span
                    className={cn(
                      'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                      SEVERITY_META[rule.activeVersion!.severity].rank >= 3 ? 'bg-danger' : SEVERITY_META[rule.activeVersion!.severity].rank === 2 ? 'bg-warning' : 'bg-info',
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium" dir="auto">
                      {rule.activeVersion!.message}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" dir="ltr">
                      <span>{rule.name}</span>
                      <code className="font-mono text-[11px]">{rule.taskType}</code>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {rule.activeVersion!.nonOverridable ? <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label={t('common.blocking')} /> : null}
                    <SeverityBadge severity={rule.activeVersion!.severity} />
                  </div>
                </li>
              ))}
              {active.length > CHECKLIST_LIMIT ? (
                <li className="px-5 py-2.5 text-xs text-muted-foreground">{t('agent.checklist.more', { count: active.length - CHECKLIST_LIMIT })}</li>
              ) : null}
            </ul>
          )}
        </Panel>

        <Panel title={t('agent.recent.title')} description={t('agent.recent.subtitle')}>
          {recent.length === 0 ? (
            <EmptyState icon={History} title={t('agent.recent.empty')} />
          ) : (
            <ul className="divide-y border-t">
              {recent.map((check) => (
                <li key={check.checkId} className="flex items-center gap-3 px-5 py-3">
                  <CheckStatusDot status={check.checkStatus} />
                  <div className="min-w-0 flex-1">
                    <code className="block truncate font-mono text-[12px]" dir="ltr">
                      {check.taskType}
                    </code>
                    <p className="text-xs text-muted-foreground">
                      {check.flagCount > 0 ? t('agent.recent.flags', { count: check.flagCount }) : t('agent.recent.noFlags')}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground" dir="ltr">
                    {formatRelative(check.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t px-5 py-3">
            <Link href="/coaching/submit" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'w-full' })}>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              {t('agent.check.cta')}
            </Link>
          </div>
        </Panel>
      </div>
    </section>
  );
}

const CHECK_STATUS_STYLE: Record<RecentCheck['checkStatus'], { dot: string; label: string }> = {
  COMPLIANT: { dot: 'bg-success', label: 'Compliant' },
  FLAGGED: { dot: 'bg-warning', label: 'Flagged' },
  ABSTAINED: { dot: 'bg-info', label: 'In human review' },
  ERROR: { dot: 'bg-danger', label: 'Error' },
};

function CheckStatusDot({ status }: { status: RecentCheck['checkStatus'] }) {
  const style = CHECK_STATUS_STYLE[status];
  return (
    <span className="flex shrink-0 items-center" title={style.label}>
      <span className={cn('h-2 w-2 rounded-full', style.dot)} aria-hidden="true" />
      <span className="visually-hidden">{style.label}</span>
    </span>
  );
}
