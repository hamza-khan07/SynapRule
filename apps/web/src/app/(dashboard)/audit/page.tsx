'use client';

// Audit Console (UC-18, FR-7.1, FR-7.2): GET /api/v1/audit/ledger/verify and GET /api/v1/audit/ledger/entries.
// Each verification is itself recorded as AUDIT_LEDGER_VERIFIED, so it runs on request only.

import * as React from 'react';
import { CheckCircle2, Download, Fingerprint, Link2, Loader2, OctagonAlert, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  VerifyLedgerQuerySchema,
  type VerifyLedgerResponse,
} from '@synaprule/shared';
import { DataSourcePill, EmptyState, ErrorState, PageHeader, Panel, TableSkeleton } from '@/components/admin/page';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/primitives';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { describeApiError } from '@/lib/api-client';
import { auditApi } from '@/lib/api/endpoints';
import { formatDateTime, formatNumber, humanizeEnum } from '@/lib/format';
import { useLanguage } from '@/lib/i18n';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

type Scope = 'full' | 'range';

interface VerificationRun {
  id: number;
  range: string;
  result: VerifyLedgerResponse;
}

export default function AuditConsolePage() {
  const { t } = useLanguage();
  const [scope, setScope] = React.useState<Scope>('full');
  const [fromSeq, setFromSeq] = React.useState('1');
  const [toSeq, setToSeq] = React.useState('');
  const [errors, setErrors] = React.useState<{ fromSeq?: string; toSeq?: string }>({});
  const [running, setRunning] = React.useState(false);
  const [requestError, setRequestError] = React.useState<string | null>(null);
  const [runs, setRuns] = React.useState<VerificationRun[]>([]);
  const nextId = React.useRef(1);
  const latest = runs[0];
  const entries = useResource(() => auditApi.entries(), []);

  function exportExamPack() {
    if (!entries.data) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      latestVerification: latest?.result ?? null,
      totalCount: entries.data.totalCount,
      latestSeq: entries.data.latestSeq,
      entries: entries.data.items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `synaprule-audit-exam-pack-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function verify() {
    const input = scope === 'full' ? {} : { fromSeq: fromSeq.trim() || '1', ...(toSeq.trim() ? { toSeq: toSeq.trim() } : {}) };
    const parsed = VerifyLedgerQuerySchema.safeParse(input);
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === 'toSeq' ? 'toSeq' : 'fromSeq';
        next[key] = key === 'toSeq' ? 'Must be a whole number no smaller than the start.' : 'Must be a whole number of 1 or more.';
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setRunning(true);
    setRequestError(null);
    try {
      const result = await auditApi.verify(scope === 'full' ? {} : parsed.data);
      const range = scope === 'full' ? 'Entire ledger' : `#${parsed.data.fromSeq} to ${parsed.data.toSeq ? `#${parsed.data.toSeq}` : 'latest'}`;
      setRuns((r) => [{ id: nextId.current++, range, result }, ...r].slice(0, 10));
      // The run itself was just appended to the ledger.
      void entries.reload();
    } catch (err) {
      setRequestError(describeApiError(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title={t('audit.title')}
        meta={<DataSourcePill source="live" />}
        description={t('audit.desc')}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section
            aria-live="polite"
            className={cn(
              'rounded-xl border p-6 shadow-panel',
              !latest ? 'bg-card' : latest.result.intact ? 'border-success/25 bg-success-soft' : 'border-danger/30 bg-danger-soft',
            )}
          >
            {running ? (
              <div className="flex items-center gap-3 text-[14px] font-medium" role="status">
                <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
                Recomputing hashes…
              </div>
            ) : !latest ? (
              <div className="flex items-start gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Fingerprint className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-[15px] font-semibold">Not verified in this session</h2>
                  <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
                    Verification recomputes each entry&rsquo;s SHA-256 hash, checks it links to the previous entry, and checks
                    every Merkle checkpoint. The verification itself is recorded in the ledger.
                  </p>
                </div>
              </div>
            ) : latest.result.intact ? (
              <ResultSummary
                icon={ShieldCheck}
                tone="success"
                title="Ledger intact"
                body={`${plural(latest.result.entriesChecked, 'entry', 'entries')} and ${plural(latest.result.checkpointsChecked, 'checkpoint', 'checkpoints')} checked: every hash matches. Nothing has been altered or removed.`}
                run={latest}
              />
            ) : (
              <ResultSummary
                icon={OctagonAlert}
                tone="danger"
                title="Tampering detected"
                body={[
                  latest.result.firstBrokenSeq ? `The hash chain breaks at entry #${latest.result.firstBrokenSeq}: it, or an entry before it, was changed after being written.` : null,
                  latest.result.brokenCheckpointSeq ? `Checkpoint covering entry #${latest.result.brokenCheckpointSeq} doesn’t match.` : null,
                  'Preserve the database and escalate to your security team before making any changes.',
                ]
                  .filter(Boolean)
                  .join(' ')}
                run={latest}
              />
            )}
          </section>

          <Panel title={t('audit.verifyHistory')} description="Runs from this browser session. Each run is also recorded in the ledger.">
            {runs.length === 0 ? (
              <EmptyState icon={Link2} title="No verifications yet" description="Run a verification to see results here." />
            ) : (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Result</TableHead>
                      <TableHead>Range</TableHead>
                      <TableHead className="text-right">Entries</TableHead>
                      <TableHead className="text-right">Checkpoints</TableHead>
                      <TableHead>Verified</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.map((run) => (
                      <TableRow key={run.id}>
                        <TableCell>
                          <span className={cn('inline-flex items-center gap-1.5 font-medium', run.result.intact ? 'text-success' : 'text-danger')}>
                            {run.result.intact ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}
                            {run.result.intact ? 'Intact' : `Broken at #${run.result.firstBrokenSeq ?? run.result.brokenCheckpointSeq}`}
                          </span>
                        </TableCell>
                        <TableCell>{run.range}</TableCell>
                        <TableCell className="tabular text-right">{formatNumber(run.result.entriesChecked)}</TableCell>
                        <TableCell className="tabular text-right">{formatNumber(run.result.checkpointsChecked)}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(run.result.verifiedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Panel>

          <Panel
            title={t('audit.entries')}
            description={
              entries.data
                ? `Showing latest ${entries.data.items.length} of ${formatNumber(entries.data.totalCount)} append-only records`
                : 'Append-only hash-chained security and compliance events'
            }
            actions={
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon-sm" aria-label="Refresh ledger entries" onClick={() => void entries.reload()}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!entries.data || entries.data.items.length === 0}
                  onClick={exportExamPack}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export JSON
                </Button>
              </div>
            }
          >
            {entries.initialLoading ? (
              <TableSkeleton rows={5} columns={4} />
            ) : entries.error ? (
              <ErrorState message={describeApiError(entries.error)} onRetry={() => void entries.reload()} />
            ) : !entries.data || entries.data.items.length === 0 ? (
              <EmptyState
                icon={Fingerprint}
                title={t('audit.emptyTitle')}
                description={t('audit.emptyDesc')}
              />
            ) : (
              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Seq</TableHead>
                      <TableHead>Event</TableHead>
                      <TableHead className="hidden md:table-cell">Hash</TableHead>
                      <TableHead>Recorded</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {entries.data.items.map((item) => (
                      <TableRow key={item.seq}>
                        <TableCell className="tabular font-mono text-xs">#{item.seq}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{humanizeEnum(item.eventType)}</Badge>
                        </TableCell>
                        <TableCell className="hidden font-mono text-[11px] text-muted-foreground md:table-cell">
                          {item.hash.slice(0, 16)}…
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatDateTime(item.createdAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Panel>
        </div>

        <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <Panel title="Run verification" bodyClassName="space-y-4 px-5 pb-5">
            <Segmented
              label="Verification scope"
              value={scope}
              onValueChange={setScope}
              options={[
                { value: 'full', label: 'Entire ledger' },
                { value: 'range', label: 'Entry range' },
              ]}
            />
            {scope === 'range' ? (
              <div className="grid grid-cols-2 gap-3">
                <Field id="from-seq" label="From entry" error={errors.fromSeq}>
                  {(props) => <Input {...props} inputMode="numeric" className="tabular" value={fromSeq} onChange={(e) => setFromSeq(e.target.value.replace(/\D/g, ''))} />}
                </Field>
                <Field id="to-seq" label="To entry" optional error={errors.toSeq}>
                  {(props) => <Input {...props} inputMode="numeric" className="tabular" placeholder="Latest" value={toSeq} onChange={(e) => setToSeq(e.target.value.replace(/\D/g, ''))} />}
                </Field>
              </div>
            ) : (
              <p className="text-xs leading-5 text-muted-foreground">Checks every entry from the first to the latest. Large ledgers take longer.</p>
            )}
            {requestError ? (
              <Alert variant="destructive">
                <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>{requestError}</p>
              </Alert>
            ) : null}
            <Button className="w-full" onClick={() => void verify()} loading={running}>
              <Fingerprint className="h-4 w-4" aria-hidden="true" />
              {t('audit.verifyBtn')}
            </Button>
          </Panel>

          <Panel title="How the ledger is protected" bodyClassName="px-5 pb-5">
            <ol className="space-y-3 text-[13px] leading-5">
              {[
                ['Append-only', 'The database rejects updates and deletes on ledger rows.'],
                ['Hash chain', 'Each entry stores the SHA-256 of its payload and of the entry before it.'],
                ['Checkpoints', 'A Merkle root is sealed every 1,000 entries, so a rewrite of history is detectable.'],
                ['Redaction', 'Personal data and secrets are removed from payloads before hashing.'],
              ].map(([title, body], i) => (
                <li key={title} className="flex gap-3">
                  <span className="tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold">{i + 1}</span>
                  <span>
                    <span className="font-medium">{title}.</span> <span className="text-muted-foreground">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </section>
  );
}

function plural(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

function ResultSummary({
  icon: Icon,
  tone,
  title,
  body,
  run,
}: {
  icon: React.ComponentType<{ className?: string }>;
  tone: 'success' | 'danger';
  title: string;
  body: string;
  run: VerificationRun;
}) {
  return (
    <div className="animate-fade-in">
      <div className="flex items-start gap-4">
        <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', tone === 'success' ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger')}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className={cn('text-lg font-semibold', tone === 'success' ? 'text-success' : 'text-danger')}>{title}</h2>
          <p className="mt-1 text-[13px] leading-6 text-foreground/85">{body}</p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-foreground/10 pt-4 text-[13px] sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Range</dt>
          <dd className="mt-0.5 font-medium">{run.range}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Entries checked</dt>
          <dd className="tabular mt-0.5 font-semibold">{formatNumber(run.result.entriesChecked)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Checkpoints</dt>
          <dd className="tabular mt-0.5 font-semibold">{formatNumber(run.result.checkpointsChecked)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Verified</dt>
          <dd className="mt-0.5 font-medium">{formatDateTime(run.result.verifiedAt)}</dd>
        </div>
      </dl>
    </div>
  );
}
