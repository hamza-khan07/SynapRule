'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleDot, FilePen, Lock, Plus, SearchX, ShieldCheck, Workflow } from 'lucide-react';
import { Severity, type Severity as SeverityT } from '@synaprule/shared';
import {
  DataSourcePill,
  EmptyState,
  ErrorState,
  PageHeader,
  Panel,
  SearchInput,
  StatStrip,
  TableSkeleton,
} from '@/components/admin/page';
import { SeverityBadge, StatusBadge } from '@/components/admin/status-badge';
import { useSession } from '@/components/shell/session-context';
import { buttonVariants } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { describeApiError } from '@/lib/api-client';
import { policiesApi, rulesApi } from '@/lib/api/endpoints';
import { formatDateTime, formatRelative } from '@/lib/format';
import { SEVERITY_META, ruleStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';

type StatusFilter = 'all' | 'active' | 'draft' | 'archived';

export default function RulesPage() {
  const router = useRouter();
  const { canAuthorRules } = useSession();
  const rules = useResource(() => rulesApi.list(), []);
  const packs = useResource(() => policiesApi.listPacks(), []);

  const [query, setQuery] = React.useState('');
  const [status, setStatus] = React.useState<StatusFilter>('all');
  const [pack, setPack] = React.useState('all');
  const [severity, setSeverity] = React.useState<'all' | SeverityT>('all');

  const items = React.useMemo(() => rules.data ?? [], [rules.data]);
  const packNames = React.useMemo(() => new Map((packs.data ?? []).map((p) => [p.id, p.name])), [packs.data]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((r) => {
        const s = ruleStatus(r);
        if (status === 'active' && s !== 'active') return false;
        if (status === 'draft' && s !== 'draft') return false;
        if (status === 'archived' && s !== 'archived' && s !== 'superseded') return false;
        if (pack !== 'all' && r.policyPackId !== pack) return false;
        const sev = (r.activeVersion ?? r.latestVersion).severity;
        if (severity !== 'all' && sev !== severity) return false;
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q) || r.taskType.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [items, query, status, pack, severity]);

  const stats = React.useMemo(
    () => ({
      total: items.length,
      active: items.filter((r) => r.activeVersion).length,
      pending: items.filter((r) => r.latestVersion.status === 'DRAFT').length,
      blocking: items.filter((r) => r.activeVersion?.nonOverridable).length,
    }),
    [items],
  );

  const filtersActive = query !== '' || status !== 'all' || pack !== 'all' || severity !== 'all';

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Rules"
        meta={<DataSourcePill source="live" />}
        description="Deterministic compliance rules evaluated on every submission before any AI is involved. Each change creates a new, auditable version."
        actions={
          canAuthorRules ? (
            <Link href="/admin/rules/new" className={buttonVariants()}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create new rule
            </Link>
          ) : undefined
        }
      />

      <StatStrip
        loading={rules.initialLoading}
        items={[
          { label: 'Total rules', value: stats.total, icon: Workflow },
          { label: 'Active', value: stats.active, icon: ShieldCheck, tone: 'success' },
          { label: 'Drafts awaiting activation', value: stats.pending, icon: FilePen, tone: stats.pending ? 'warning' : 'default' },
          { label: 'Blocking rules', value: stats.blocking, icon: Lock, hint: 'Cannot be overridden by agents' },
        ]}
      />

      <Panel
        title="Rule library"
        description={rules.data ? `${filtered.length} of ${items.length} shown` : undefined}
        toolbar={
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <SearchInput value={query} onChange={setQuery} label="Search rules" placeholder="Search name, description or task" className="lg:w-72" />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:flex">
              <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="h-8 lg:w-36">
                <option value="all">Any status</option>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Inactive</option>
              </Select>
              <Select aria-label="Filter by policy pack" value={pack} onChange={(e) => setPack(e.target.value)} className="h-8 lg:w-48">
                <option value="all">All policy packs</option>
                {(packs.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select aria-label="Filter by severity" value={severity} onChange={(e) => setSeverity(e.target.value as 'all' | SeverityT)} className="h-8 lg:w-36">
                <option value="all">Any severity</option>
                {Object.values(Severity).map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_META[s].label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        }
      >
        {rules.initialLoading ? (
          <TableSkeleton columns={6} />
        ) : rules.error ? (
          <ErrorState message={describeApiError(rules.error)} onRetry={() => void rules.reload()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Workflow}
            title="No rules yet"
            description="Build one visually or describe it in plain language. Rules cite policy clauses so every flag is explainable."
            action={
              canAuthorRules ? (
                <Link href="/admin/rules/new" className={buttonVariants()}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create new rule
                </Link>
              ) : undefined
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No rules match these filters"
            action={
              filtersActive ? (
                <button
                  type="button"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  onClick={() => { setQuery(''); setStatus('all'); setPack('all'); setSeverity('all'); }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Rule</TableHead>
                  <TableHead className="hidden lg:table-cell">Policy pack</TableHead>
                  <TableHead className="hidden md:table-cell">Severity</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Last updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((rule) => {
                  const current = rule.activeVersion ?? rule.latestVersion;
                  const pendingDraft = rule.activeVersion && rule.latestVersion.versionNumber > rule.activeVersion.versionNumber;
                  return (
                    <TableRow key={rule.id} interactive onClick={() => router.push(`/admin/rules/${rule.id}`)}>
                      <TableCell className="max-w-[420px]">
                        <Link
                          href={`/admin/rules/${rule.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center gap-1.5 font-medium hover:underline"
                        >
                          {current.nonOverridable ? (
                            <Tooltip content="Blocking: agents cannot override">
                              <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Blocking rule" />
                            </Tooltip>
                          ) : null}
                          <span className="truncate">{rule.name}</span>
                        </Link>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          <span className="font-mono">{rule.taskType}</span>
                          {rule.description ? `, ${rule.description}` : ''}
                        </p>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">{packNames.get(rule.policyPackId) ?? '—'}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        <SeverityBadge severity={current.severity} />
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-[13px]">v{current.versionNumber}</span>
                        {pendingDraft ? (
                          <span className="ml-1.5 inline-flex items-center gap-1 text-xs text-warning">
                            <CircleDot className="h-3 w-3" aria-hidden="true" />v{rule.latestVersion.versionNumber} draft
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={ruleStatus(rule)} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                        <Tooltip content={formatDateTime(rule.updatedAt)}>
                          <span tabIndex={0}>{formatRelative(rule.updatedAt)}</span>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>
    </section>
  );
}
