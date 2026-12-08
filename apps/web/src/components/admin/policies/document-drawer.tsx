'use client';

import * as React from 'react';
import { AlertOctagon, FileText, ListTree, RotateCcw, Trash2 } from 'lucide-react';
import { DetailList, EmptyState, ErrorState, SearchInput } from '@/components/admin/page';
import { StatusBadge } from '@/components/admin/status-badge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { describeApiError } from '@/lib/api-client';
import { policiesApi } from '@/lib/api/endpoints';
import { formatBytes, formatDate, formatDateTime, humanizeEnum } from '@/lib/format';
import { documentDisplayStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';
import { PipelineSteps } from './pipeline';
import type { DocumentRow } from './use-policy-library';

export function DocumentDrawer({
  row,
  canRetry,
  canDelete = false,
  onOpenChange,
  onRetry,
  onDelete,
}: {
  row: DocumentRow | null;
  canRetry: boolean;
  canDelete?: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: (row: DocumentRow) => void;
  onDelete?: (row: DocumentRow) => void;
}) {
  return (
    <Sheet open={row !== null} onOpenChange={onOpenChange}>
      <SheetContent width="lg" aria-describedby={undefined}>
        {row ? <DrawerBody row={row} canRetry={canRetry} canDelete={canDelete} onRetry={onRetry} onDelete={onDelete} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({
  row,
  canRetry,
  canDelete,
  onRetry,
  onDelete,
}: {
  row: DocumentRow;
  canRetry: boolean;
  canDelete: boolean;
  onRetry: (row: DocumentRow) => void;
  onDelete?: (row: DocumentRow) => void;
}) {
  const { document, pack, latest } = row;
  const failed = latest.status === 'FAILED' || latest.status === 'QUARANTINED';
  const completed = latest.status === 'INDEXED' || latest.status === 'PUBLISHED';

  return (
    <>
      <SheetHeader>
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border bg-muted/50">
            <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <SheetTitle className="text-base font-semibold leading-6">{document.title}</SheetTitle>
            <SheetDescription className="mt-0.5 text-[13px] text-muted-foreground">
              {pack.name}, version {latest.versionLabel}
            </SheetDescription>
          </div>
        </div>
        <div className="mt-4 rounded-lg border bg-muted/30 px-4 py-3">
          <PipelineSteps status={latest.status} />
        </div>
      </SheetHeader>
      <SheetBody className="space-y-6">
        {failed ? (
          <Alert variant="destructive">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Processing failed</p>
              <p>{latest.errorMessage ?? 'The ingestion worker did not report a reason.'}</p>
              <p className="text-xs opacity-80">Check that the file is a text-based PDF or DOCX with numbered clauses, then retry.</p>
            </div>
          </Alert>
        ) : null}

        <section className="space-y-2.5">
          <h3 className="text-[13px] font-semibold">Details</h3>
          <DetailList
            items={[
              { label: 'Document type', value: document.documentType === 'SOP' ? 'SOP' : humanizeEnum(document.documentType) },
              { label: 'Format', value: latest.format },
              { label: 'File size', value: <span className="tabular">{formatBytes(latest.fileSizeBytes)}</span> },
              { label: 'Clauses extracted', value: <span className="tabular">{completed ? latest.clauseCount : '—'}</span> },
              { label: 'Effective date', value: formatDate(latest.effectiveDate) },
              { label: 'Uploaded', value: formatDateTime(latest.createdAt) },
              { label: 'Last status change', value: formatDateTime(latest.updatedAt) },
            ]}
          />
        </section>

        <section className="space-y-2.5">
          <h3 className="text-[13px] font-semibold">Version history</h3>
          <ol className="divide-y rounded-lg border">
            {document.versions.map((v, i) => (
              <li key={v.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className={cn('font-mono text-xs', i === 0 ? 'font-semibold' : 'text-muted-foreground')}>{v.versionLabel}</span>
                <span className="text-muted-foreground">{formatDateTime(v.createdAt)}</span>
                <span className="tabular ml-auto hidden text-xs text-muted-foreground sm:inline">{formatBytes(v.fileSizeBytes)}</span>
                <StatusBadge status={documentDisplayStatus(v.status)} />
              </li>
            ))}
          </ol>
        </section>

        {completed ? <ClausePreview versionId={latest.id} /> : null}
      </SheetBody>
      {(failed && canRetry) || (canDelete && onDelete) ? (
        <SheetFooter>
          {canDelete && onDelete ? (
            <Button variant="destructive" onClick={() => onDelete(row)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete document
            </Button>
          ) : null}
          {failed && canRetry ? (
            <Button onClick={() => onRetry(row)}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Retry processing
            </Button>
          ) : null}
        </SheetFooter>
      ) : null}
    </>
  );
}

function ClausePreview({ versionId }: { versionId: string }) {
  const clauses = useResource(() => policiesApi.listClauses(versionId), [versionId]);
  const [query, setQuery] = React.useState('');
  const items = clauses.data ?? [];
  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (c) =>
          c.body.toLowerCase().includes(q) ||
          (c.heading ?? '').toLowerCase().includes(q) ||
          (c.sectionNo ?? '').includes(q),
      )
    : items;

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold">Extracted clauses</h3>
        {items.length > 0 ? (
          <SearchInput value={query} onChange={setQuery} label="Search clauses" placeholder="Search clauses" className="w-52" />
        ) : null}
      </div>
      {clauses.initialLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : clauses.error ? (
        <ErrorState message={describeApiError(clauses.error)} onRetry={() => void clauses.reload()} className="py-6" />
      ) : items.length === 0 ? (
        <EmptyState icon={ListTree} title="No clauses were extracted" className="py-8" />
      ) : (
        <ol className="max-h-[420px] divide-y overflow-y-auto rounded-lg border">
          {filtered.map((clause) => (
            <li key={clause.id} className="px-4 py-3">
              <p className="flex items-baseline gap-2 text-[13px]">
                {clause.sectionNo ? <span className="font-mono text-xs font-medium text-primary">§{clause.sectionNo}</span> : null}
                <span className="font-medium">{clause.heading ?? 'Untitled clause'}</span>
              </p>
              <p className="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">{clause.body}</p>
            </li>
          ))}
          {filtered.length === 0 ? (
            <li className="px-4 py-6 text-center text-xs text-muted-foreground">No clauses match “{query}”.</li>
          ) : null}
        </ol>
      )}
    </section>
  );
}
