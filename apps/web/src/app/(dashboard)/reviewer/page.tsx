'use client';

// Reviewer Console (UC-14, FR-7.4, FR-7.5, FR-7.7): escalation queue with SLA, case context, and signed verdicts.
// GET /api/v1/oversight/cases, POST /api/v1/oversight/cases/:caseId/verdict.

import * as React from 'react';
import {
  AlarmClock,
  CheckCircle2,
  Copy,
  FileSignature,
  Inbox,
  OctagonAlert,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { FeedbackLabel, VerdictDecision } from '@synaprule/shared';
import type { CaseStatus, EscalationCaseDto, Severity } from '@synaprule/shared';
import {
  SubmitVerdictRequestSchema,
} from '@synaprule/shared';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { DataSourcePill, DetailList, EmptyState, ErrorState, PageHeader, Panel, StatStrip, TableSkeleton } from '@/components/admin/page';
import { SeverityBadge } from '@/components/admin/status-badge';
import { useSession } from '@/components/shell/session-context';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/primitives';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { oversightApi, type SignedVerdictResponse } from '@/lib/api/endpoints';
import { formatDateTime, formatPercent, formatRelative } from '@/lib/format';
import { useLanguage } from '@/lib/i18n';
import { SEVERITY_META } from '@/lib/status';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

type QueueFilter = 'open' | 'resolved' | 'all';

const OPEN_STATUSES: ReadonlySet<CaseStatus> = new Set(['OPEN', 'ASSIGNED', 'AWAITING_INFO', 'ESCALATED_L2']);

const CASE_STATUS_META: Record<CaseStatus, { label: string; variant: BadgeVariant }> = {
  OPEN: { label: 'Open', variant: 'warning' },
  ASSIGNED: { label: 'Assigned', variant: 'info' },
  AWAITING_INFO: { label: 'Awaiting info', variant: 'neutral' },
  ESCALATED_L2: { label: 'Escalated L2', variant: 'danger' },
  RESOLVED: { label: 'Resolved', variant: 'success' },
  CLOSED: { label: 'Closed', variant: 'outline' },
};

const DECISIONS: Array<{ value: VerdictDecision; label: string; effect: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'APPROVE', label: 'Approve override', effect: 'The agent’s override stands and the submission is approved.', icon: CheckCircle2 },
  { value: 'REJECT', label: 'Reject override', effect: 'The flag is upheld and the submission is rejected.', icon: XCircle },
  { value: 'RETURN', label: 'Return to agent', effect: 'The flag reopens and the submission goes back to draft for changes.', icon: RotateCcw },
];

const FEEDBACK: Array<{ value: FeedbackLabel; label: string }> = [
  { value: 'AI_CORRECT', label: 'AI flag was correct' },
  { value: 'AI_WRONG', label: 'AI flag was wrong' },
  { value: 'NOT_APPLICABLE', label: 'Not applicable' },
];

function shortId(id: string) {
  return id.slice(0, 8).toUpperCase();
}

function slaState(c: EscalationCaseDto, now: number): 'overdue' | 'soon' | 'ok' | 'done' {
  if (!OPEN_STATUSES.has(c.status)) return 'done';
  const due = new Date(c.slaDueAt).getTime();
  if (due < now) return 'overdue';
  if (due - now < 4 * 3_600_000) return 'soon';
  return 'ok';
}

function formatDue(iso: string, now: number): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const span = h >= 48 ? `${Math.round(h / 24)}d` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  return diff < 0 ? `${span} overdue` : `in ${span}`;
}

export default function ReviewerQueuePage() {
  const { user } = useSession();
  const { t } = useLanguage();
  const canDecide = user.role === 'COMPLIANCE_OFFICER' || user.role === 'TENANT_ADMIN';
  const cases = useResource(() => oversightApi.listCases(), []);
  const [filter, setFilter] = React.useState<QueueFilter>('open');
  const [severity, setSeverity] = React.useState<'all' | Severity>('all');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const items = React.useMemo(() => cases.data ?? [], [cases.data]);
  const openCases = items.filter((c) => OPEN_STATUSES.has(c.status));
  const overdue = openCases.filter((c) => new Date(c.slaDueAt).getTime() < now).length;
  const urgent = openCases.filter((c) => SEVERITY_META[c.severity].rank >= 3).length;

  const filtered = React.useMemo(
    () =>
      items
        .filter((c) => (filter === 'all' ? true : filter === 'open' ? OPEN_STATUSES.has(c.status) : !OPEN_STATUSES.has(c.status)))
        .filter((c) => severity === 'all' || c.severity === severity)
        .sort((a, b) => {
          const ao = OPEN_STATUSES.has(a.status) ? 0 : 1;
          const bo = OPEN_STATUSES.has(b.status) ? 0 : 1;
          return ao - bo || a.slaDueAt.localeCompare(b.slaDueAt);
        }),
    [items, filter, severity],
  );
  const selected = items.find((c) => c.id === selectedId) ?? null;

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title={t('reviewer.title')}
        meta={<DataSourcePill source="live" />}
        description={t('reviewer.desc')}
        actions={
          <Button variant="outline" onClick={() => void cases.reload()} loading={cases.loading && !cases.initialLoading}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t('common.refresh')}
          </Button>
        }
      />

      {cases.error ? null : (
        <StatStrip
          loading={cases.initialLoading}
          items={[
            { label: 'Open cases', icon: Inbox, value: openCases.length },
            { label: 'Past SLA', icon: AlarmClock, value: overdue, tone: overdue > 0 ? 'danger' : 'muted', hint: overdue > 0 ? 'Review these first' : 'Nothing overdue' },
            { label: 'High or critical', icon: ShieldAlert, value: urgent, tone: urgent > 0 ? 'warning' : 'muted' },
            { label: 'Resolved', icon: ShieldCheck, value: items.length - openCases.length, tone: 'success' },
          ]}
        />
      )}

      <Panel
        title="Escalation cases"
        description={cases.data ? `${filtered.length} of ${items.length} shown, soonest deadline first` : undefined}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Case status"
              value={filter}
              onValueChange={setFilter}
              size="sm"
              options={[
                { value: 'open', label: `Open (${openCases.length})` },
                { value: 'resolved', label: 'Resolved' },
                { value: 'all', label: 'All' },
              ]}
            />
            <Select aria-label="Severity" className="h-8 w-40" value={severity} onChange={(e) => setSeverity(e.target.value as 'all' | Severity)}>
              <option value="all">All severities</option>
              {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const).map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_META[s].label}
                </option>
              ))}
            </Select>
          </div>
        }
      >
        {cases.initialLoading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : cases.error ? (
          <ErrorState message={describeApiError(cases.error)} onRetry={() => void cases.reload()} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={filter === 'open' ? t('reviewer.emptyTitle') : 'No cases match these filters'}
            description={filter === 'open' ? t('reviewer.emptyDesc') : 'Try another status or severity.'}
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Case</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>SLA</TableHead>
                  <TableHead>Opened</TableHead>
                  <TableHead>
                    <span className="visually-hidden">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => {
                  const sla = slaState(c, now);
                  return (
                    <TableRow key={c.id} interactive onClick={() => setSelectedId(c.id)}>
                      <TableCell>
                        <span className="font-mono text-[12px] font-medium">#{shortId(c.id)}</span>
                        <span className="ms-2 text-xs text-muted-foreground">Level {c.level}</span>
                      </TableCell>
                      <TableCell>
                        <SeverityBadge severity={c.severity} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={CASE_STATUS_META[c.status].variant}>{CASE_STATUS_META[c.status].label}</Badge>
                      </TableCell>
                      <TableCell>
                        {sla === 'done' ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]',
                              sla === 'overdue' ? 'font-medium text-danger' : sla === 'soon' ? 'font-medium text-warning' : 'text-foreground',
                            )}
                            title={formatDateTime(c.slaDueAt)}
                          >
                            {sla === 'overdue' ? <OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" /> : <AlarmClock className="h-3.5 w-3.5" aria-hidden="true" />}
                            {formatDue(c.slaDueAt, now)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{formatRelative(c.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant={OPEN_STATUSES.has(c.status) && canDecide ? 'outline' : 'ghost'}
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(c.id);
                          }}
                        >
                          {OPEN_STATUSES.has(c.status) && canDecide ? 'Review' : 'View'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <CaseDrawer
        caseItem={selected}
        canDecide={canDecide}
        now={now}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onDecided={(updated) =>
          // The verdict response carries no case context, so keep the detail already loaded.
          cases.mutate((prev) => (prev ?? []).map((c) => (c.id === updated.id ? { ...updated, detail: updated.detail ?? c.detail } : c)))
        }
      />
    </section>
  );
}

function CaseDrawer({
  caseItem,
  canDecide,
  now,
  onOpenChange,
  onDecided,
}: {
  caseItem: EscalationCaseDto | null;
  canDecide: boolean;
  now: number;
  onOpenChange: (open: boolean) => void;
  onDecided: (updated: EscalationCaseDto) => void;
}) {
  const [decision, setDecision] = React.useState<VerdictDecision | null>(null);
  const [reason, setReason] = React.useState('');
  const [feedback, setFeedback] = React.useState<'' | FeedbackLabel>('');
  const [errors, setErrors] = React.useState<{ decision?: string; reason?: string }>({});
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [signed, setSigned] = React.useState<SignedVerdictResponse | null>(null);
  const caseId = caseItem?.id;

  React.useEffect(() => {
    setDecision(null);
    setReason('');
    setFeedback('');
    setErrors({});
    setSigned(null);
  }, [caseId]);

  if (!caseItem) return <Sheet open={false} onOpenChange={onOpenChange} />;
  const open = OPEN_STATUSES.has(caseItem.status);
  const verdict = signed?.verdict ?? caseItem.verdict;

  function review() {
    const parsed = SubmitVerdictRequestSchema.safeParse({ decision, reason, ...(feedback ? { feedbackLabel: feedback } : {}) });
    if (!parsed.success) {
      setErrors({
        decision: decision ? undefined : 'Choose a decision.',
        reason: reason.trim().length < 5 ? 'Explain the decision in at least 5 characters. It is stored with your signature.' : undefined,
      });
      return;
    }
    setErrors({});
    setConfirmOpen(true);
  }

  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent width="lg">
        <SheetHeader>
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle className="font-mono text-base">Case #{shortId(caseItem.id)}</SheetTitle>
            <SeverityBadge severity={caseItem.severity} />
            <Badge variant={CASE_STATUS_META[caseItem.status].variant}>{CASE_STATUS_META[caseItem.status].label}</Badge>
          </div>
          <SheetDescription>
            Opened {formatDateTime(caseItem.createdAt)}. {open ? `Decision due ${formatDue(caseItem.slaDueAt, now)}.` : 'This case is closed.'}
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-5">
          <DetailList
            items={[
              { label: 'Escalation level', value: `Level ${caseItem.level}` },
              { label: 'SLA deadline', value: formatDateTime(caseItem.slaDueAt) },
              { label: 'Task type', value: caseItem.detail?.taskType ? <code className="font-mono text-[12px]">{caseItem.detail.taskType}</code> : '—' },
              { label: 'Confidence', value: caseItem.detail ? formatPercent(caseItem.detail.confidence) : '—' },
              { label: 'Flag', value: <code className="font-mono text-[12px]">{caseItem.flagId}</code> },
              { label: 'Submission', value: <code className="font-mono text-[12px]">{caseItem.submissionId}</code> },
            ]}
          />
          {caseItem.detail ? (
            <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Flag reason{caseItem.detail.fieldName ? ` (${caseItem.detail.fieldName})` : ''}
                </p>
                <p className="mt-1 text-[13px] leading-6">{caseItem.detail.reason}</p>
              </div>
              {caseItem.detail.overrideJustification ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Agent justification{caseItem.detail.overriddenByName ? ` · ${caseItem.detail.overriddenByName}` : ''}
                  </p>
                  <p className="mt-1 text-[13px] leading-6">{caseItem.detail.overrideJustification}</p>
                </div>
              ) : null}
              {Object.keys(caseItem.detail.submissionFields).length > 0 ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Submitted fields</p>
                  <pre className="mt-1 overflow-x-auto rounded-lg border bg-card p-2.5 font-mono text-[11px] leading-5">
                    {JSON.stringify(caseItem.detail.submissionFields, null, 2)}
                  </pre>
                </div>
              ) : null}
              {caseItem.detail.citations.length > 0 ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Policy citations</p>
                  <ul className="mt-1.5 space-y-2">
                    {caseItem.detail.citations.map((c) => (
                      <li key={c.clauseId} className="rounded-lg border bg-card px-3 py-2 text-xs">
                        <p className="font-medium">
                          {c.documentTitle}
                          {c.sectionNo ? ` · §${c.sectionNo}` : ''}
                        </p>
                        <p className="mt-1 text-muted-foreground">{c.excerpt}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs leading-5 text-muted-foreground">
              Detailed flag context is unavailable for this case; verify the submission ID in the audit ledger.
            </p>
          )}

          {verdict ? (
            <div className="space-y-3 rounded-xl border border-success/25 bg-success-soft p-4">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-success">
                <FileSignature className="h-4 w-4" aria-hidden="true" />
                Signed verdict: {DECISIONS.find((d) => d.value === verdict.decision)?.label}
              </p>
              <p className="text-[13px] leading-6">{verdict.reason}</p>
              <p className="text-xs text-muted-foreground">
                Signed {formatDateTime(verdict.signedAt)}
                {verdict.feedbackLabel ? `, feedback: ${FEEDBACK.find((f) => f.value === verdict.feedbackLabel)?.label}` : ''}
              </p>
              {signed ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium">Signature digest (SHA-256)</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded bg-card px-2 py-1.5 font-mono text-[11px]">{signed.signatureDigest}</code>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Copy signature digest"
                      onClick={() => {
                        void navigator.clipboard.writeText(signed.signatureDigest);
                        toast.success('Digest copied');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : open && canDecide ? (
            <fieldset className="space-y-4">
              <legend className="text-[13px] font-semibold">Your verdict</legend>
              <div role="radiogroup" aria-label="Decision" className="grid gap-2">
                {DECISIONS.map((d) => {
                  const Icon = d.icon;
                  const active = decision === d.value;
                  return (
                    <button
                      key={d.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setDecision(d.value);
                        setErrors((e) => ({ ...e, decision: undefined }));
                      }}
                      className={cn(
                        'flex items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active ? 'border-primary/50 bg-primary/[0.05]' : 'hover:bg-muted/50',
                      )}
                    >
                      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                      <span>
                        <span className="block text-[13px] font-medium">{d.label}</span>
                        <span className="block text-xs text-muted-foreground">{d.effect}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.decision ? <p className="text-xs text-danger">{errors.decision}</p> : null}
              <Field id="verdict-reason" label="Reason" hint="Stored with your signature in the audit ledger." error={errors.reason} required>
                {(props) => (
                  <Textarea
                    {...props}
                    rows={4}
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (errors.reason) setErrors((x) => ({ ...x, reason: undefined }));
                    }}
                  />
                )}
              </Field>
              <Field id="verdict-feedback" label="Was the AI right?" hint="Used to measure AI accuracy over time." optional>
                {(props) => (
                  <Select {...props} value={feedback} onChange={(e) => setFeedback(e.target.value as '' | FeedbackLabel)}>
                    <option value="">No feedback</option>
                    {FEEDBACK.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </fieldset>
          ) : open ? (
            <Alert variant="info">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>Only compliance officers and tenant admins can sign verdicts. You can view this case.</p>
            </Alert>
          ) : null}
        </SheetBody>
        {open && canDecide && !verdict ? (
          <SheetFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={review}>
              <FileSignature className="h-4 w-4" aria-hidden="true" />
              Sign verdict
            </Button>
          </SheetFooter>
        ) : null}
      </SheetContent>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tone={decision === 'REJECT' ? 'danger' : 'default'}
        title={`${DECISIONS.find((d) => d.value === decision)?.label ?? 'Sign verdict'}?`}
        description={`${DECISIONS.find((d) => d.value === decision)?.effect ?? ''} Your verdict is signed and written to the tamper-evident ledger; it can’t be edited afterwards.`}
        confirmLabel="Sign and submit"
        onConfirm={async () => {
          if (!decision) return;
          try {
            const result = await oversightApi.submitVerdict(caseItem.id, {
              decision,
              reason: reason.trim(),
              ...(feedback ? { feedbackLabel: feedback } : {}),
            });
            setSigned(result);
            onDecided(result.escalationCase);
            toast.success('Verdict signed', { description: `Case #${shortId(caseItem.id)} is resolved.` });
          } catch (err) {
            toast.error('Verdict was not saved', { description: describeApiError(err) });
            throw err;
          }
        }}
      />
    </Sheet>
  );
}
