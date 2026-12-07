'use client';

import * as React from 'react';
import { ChevronDown, GitCompareArrows, History, PlayCircle, RotateCcw } from 'lucide-react';
import type { RuleDto, RuleVersionDto } from '@synaprule/shared';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/admin/page';
import { SeverityBadge, StatusBadge } from '@/components/admin/status-badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
import { Tooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { rulesApi } from '@/lib/api/endpoints';
import { diffLines, prettyJson } from '@/lib/diff';
import { formatDateTime, formatRelative } from '@/lib/format';
import { SEVERITY_META, ruleDisplayStatus } from '@/lib/status';
import { cn } from '@/lib/utils';
import { JsonView } from './logic-panel';

/** Change summary derived from the stored versions (the API does not store a free-text summary). */
export function summarizeChanges(prev: RuleVersionDto | undefined, curr: RuleVersionDto): string[] {
  if (!prev) return ['Initial version'];
  const changes: string[] = [];
  if (prettyJson(prev.logic) !== prettyJson(curr.logic)) changes.push('Logic changed');
  if (prev.severity !== curr.severity) {
    changes.push(`Severity ${SEVERITY_META[prev.severity].label} → ${SEVERITY_META[curr.severity].label}`);
  }
  if (prev.nonOverridable !== curr.nonOverridable) changes.push(curr.nonOverridable ? 'Now blocking' : 'No longer blocking');
  if (prev.message !== curr.message) changes.push('Agent message edited');
  const added = curr.citedClauseIds.filter((c) => !prev.citedClauseIds.includes(c)).length;
  const removed = prev.citedClauseIds.filter((c) => !curr.citedClauseIds.includes(c)).length;
  if (added || removed) changes.push(`Citations ${added ? `+${added}` : ''}${added && removed ? ' / ' : ''}${removed ? `−${removed}` : ''}`);
  return changes.length ? changes : ['No changes from previous version'];
}

type PendingAction = { kind: 'activate' | 'rollback'; version: RuleVersionDto };

export function VersionHistory({
  rule,
  versions,
  loading,
  error,
  onReload,
  onRuleChanged,
  canManage,
}: {
  rule: RuleDto;
  versions: RuleVersionDto[] | undefined;
  loading: boolean;
  error: Error | null;
  onReload: () => void;
  onRuleChanged: (rule: RuleDto) => void;
  canManage: boolean;
}) {
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<PendingAction | null>(null);
  const [compare, setCompare] = React.useState<{ base: string; target: string } | null>(null);

  const sorted = React.useMemo(() => [...(versions ?? [])].sort((a, b) => b.versionNumber - a.versionNumber), [versions]);
  const ascending = React.useMemo(() => [...sorted].reverse(), [sorted]);
  const activeId = rule.activeVersion?.id ?? null;

  async function runAction(reason: string | undefined) {
    if (!pending) return;
    try {
      const updated =
        pending.kind === 'activate'
          ? await rulesApi.activate(rule.id, pending.version.id)
          : await rulesApi.rollback(rule.id, pending.version.id, reason);
      onRuleChanged(updated);
      onReload();
      toast.success(
        pending.kind === 'activate'
          ? `Version ${pending.version.versionNumber} activated`
          : `Rolled back to version ${pending.version.versionNumber}`,
        { description: 'Recorded in the audit ledger. New submissions use this version immediately.' },
      );
    } catch (err) {
      toast.error(pending.kind === 'activate' ? 'Activation failed' : 'Rollback failed', { description: describeApiError(err) });
      throw err;
    }
  }

  if (loading && !versions) return <TableSkeleton rows={4} columns={4} />;
  if (error) return <ErrorState message={describeApiError(error)} onRetry={onReload} />;
  if (sorted.length === 0) return <EmptyState icon={History} title="No versions recorded" />;

  const active = sorted.find((v) => v.id === activeId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">
          {sorted.length} version{sorted.length === 1 ? '' : 's'}. Versions are immutable; rolling back re-activates an earlier one.
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={sorted.length < 2}
          onClick={() =>
            setCompare({ base: (sorted[1] ?? sorted[0])!.id, target: sorted[0]!.id })
          }
        >
          <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
          Compare versions
        </Button>
      </div>

      <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-border">
        {sorted.map((version) => {
          const isActive = version.id === activeId;
          const prev = ascending[ascending.indexOf(version) - 1];
          const changes = summarizeChanges(prev, version);
          const open = expanded === version.id;
          const canRollback = canManage && !isActive && version.status === 'SUPERSEDED' && activeId !== null;
          const canActivate = canManage && version.status === 'DRAFT';
          return (
            <li key={version.id} className="relative pl-12">
              <span
                aria-hidden="true"
                className={cn(
                  'absolute left-0 top-3 flex h-10 w-10 items-center justify-center rounded-full border-2 bg-card font-mono text-xs font-semibold',
                  isActive ? 'border-success text-success shadow-[0_0_0_4px_hsl(var(--success-soft))]' : 'border-border text-muted-foreground',
                )}
              >
                v{version.versionNumber}
              </span>
              <div className={cn('rounded-xl border bg-card shadow-panel', isActive && 'border-success/40')}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold">Version {version.versionNumber}</span>
                      <StatusBadge status={ruleDisplayStatus(version.status)} />
                      {isActive ? <span className="text-xs font-medium text-success">Currently enforced</span> : null}
                      <SeverityBadge severity={version.severity} />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <Tooltip content={formatDateTime(version.createdAt)}>
                        <span tabIndex={0}>{formatRelative(version.createdAt)}</span>
                      </Tooltip>
                      <span aria-hidden="true"> · </span>
                      <Tooltip content="The rule versions API does not record the author yet. The audit ledger does.">
                        <span tabIndex={0} className="cursor-help border-b border-dotted">Author in audit ledger</span>
                      </Tooltip>
                    </p>
                    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Changes">
                      {changes.map((c) => (
                        <li key={c} className="rounded-md bg-muted px-2 py-0.5 text-xs text-foreground/80">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {active && !isActive ? (
                      <Button variant="ghost" size="sm" onClick={() => setCompare({ base: active.id, target: version.id })}>
                        <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                        Compare with active
                      </Button>
                    ) : null}
                    {canActivate ? (
                      <Button size="sm" onClick={() => setPending({ kind: 'activate', version })}>
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Activate
                      </Button>
                    ) : null}
                    {canRollback ? (
                      <Button variant="outline" size="sm" onClick={() => setPending({ kind: 'rollback', version })}>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Roll back to this
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-expanded={open}
                      aria-label={open ? `Hide version ${version.versionNumber} logic` : `Show version ${version.versionNumber} logic`}
                      onClick={() => setExpanded(open ? null : version.id)}
                    >
                      <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {open ? (
                  <div className="grid gap-3 border-t bg-[hsl(220_25%_98.5%)] px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <JsonView value={version.logic} className="max-h-72" />
                    <div className="space-y-2 text-[13px]">
                      <p className="text-xs font-medium text-muted-foreground">Agent message</p>
                      <p className="leading-5">{version.message}</p>
                      <p className="pt-1 text-xs text-muted-foreground">
                        {version.citedClauseIds.length} cited clause{version.citedClauseIds.length === 1 ? '' : 's'}
                        {version.nonOverridable ? ', blocks submission' : ', overridable with justification'}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => (!o ? setPending(null) : undefined)}
        tone={pending?.kind === 'rollback' ? 'danger' : 'default'}
        title={
          pending?.kind === 'rollback'
            ? `Roll back to version ${pending.version.versionNumber}?`
            : `Activate version ${pending?.version.versionNumber ?? ''}?`
        }
        description={
          pending?.kind === 'rollback'
            ? `Version ${active?.versionNumber ?? ''} stops being enforced and version ${pending.version.versionNumber} becomes active for all new submissions.`
            : 'This version replaces the currently active version for all new submissions.'
        }
        confirmLabel={pending?.kind === 'rollback' ? 'Roll back' : 'Activate version'}
        reason={pending?.kind === 'rollback' ? { label: 'Reason for rollback', placeholder: 'e.g. v4 flagged valid deposits' } : undefined}
        onConfirm={runAction}
      />

      <CompareDialog versions={sorted} activeId={activeId} state={compare} onChange={setCompare} />
    </div>
  );
}

function CompareDialog({
  versions,
  activeId,
  state,
  onChange,
}: {
  versions: RuleVersionDto[];
  activeId: string | null;
  state: { base: string; target: string } | null;
  onChange: (state: { base: string; target: string } | null) => void;
}) {
  const base = versions.find((v) => v.id === state?.base);
  const target = versions.find((v) => v.id === state?.target);
  const lines = React.useMemo(
    () => (base && target ? diffLines(prettyJson(base.logic), prettyJson(target.logic)) : []),
    [base, target],
  );
  const label = (v: RuleVersionDto) => `Version ${v.versionNumber}${v.id === activeId ? ' (active)' : ''}`;

  const props: Array<{ name: string; a: string; b: string }> =
    base && target
      ? [
          { name: 'Severity', a: SEVERITY_META[base.severity].label, b: SEVERITY_META[target.severity].label },
          { name: 'Blocking', a: base.nonOverridable ? 'Yes' : 'No', b: target.nonOverridable ? 'Yes' : 'No' },
          { name: 'Cited clauses', a: String(base.citedClauseIds.length), b: String(target.citedClauseIds.length) },
          { name: 'Agent message', a: base.message, b: target.message },
        ]
      : [];

  return (
    <Dialog open={state !== null} onOpenChange={(o) => (!o ? onChange(null) : undefined)}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>Compare versions</DialogTitle>
          <DialogDescription>Removed lines are red, added lines are green.</DialogDescription>
        </DialogHeader>
        {state && base && target ? (
          <DialogBody className="space-y-4 pb-6">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select aria-label="Base version" value={state.base} onChange={(e) => onChange({ ...state, base: e.target.value })}>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {label(v)}
                  </option>
                ))}
              </Select>
              <Select aria-label="Compared version" value={state.target} onChange={(e) => onChange({ ...state, target: e.target.value })}>
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {label(v)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-[13px]">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-36 px-4 py-2 text-left font-medium">Property</th>
                    <th scope="col" className="px-4 py-2 text-left font-medium">{label(base)}</th>
                    <th scope="col" className="px-4 py-2 text-left font-medium">{label(target)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {props.map((p) => (
                    <tr key={p.name} className={p.a !== p.b ? 'bg-warning-soft/40' : undefined}>
                      <th scope="row" className="px-4 py-2 text-left font-medium text-muted-foreground">{p.name}</th>
                      <td className="px-4 py-2 align-top">{p.a}</td>
                      <td className="px-4 py-2 align-top">{p.b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-hidden rounded-lg border">
              <p className="border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground">JSON-Logic</p>
              <pre className="max-h-[360px] overflow-auto py-2 font-mono text-[12.5px] leading-5" aria-label="Logic diff">
                {lines.map((line, i) => (
                  <div
                    key={i}
                    className={cn(
                      'flex px-4',
                      line.kind === 'add' && 'bg-success-soft text-[hsl(152_55%_22%)]',
                      line.kind === 'del' && 'bg-danger-soft text-[hsl(0_60%_32%)]',
                    )}
                  >
                    <span className="w-5 shrink-0 select-none text-muted-foreground" aria-hidden="true">
                      {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
                    </span>
                    <span className="visually-hidden">{line.kind === 'add' ? 'Added: ' : line.kind === 'del' ? 'Removed: ' : ''}</span>
                    <span className="whitespace-pre">{line.text}</span>
                  </div>
                ))}
              </pre>
            </div>
          </DialogBody>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
