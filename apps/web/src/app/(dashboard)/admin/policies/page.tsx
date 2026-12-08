'use client';

import * as React from 'react';
import {
  CheckCircle2,
  Eye,
  FileStack,
  FolderPlus,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  SearchX,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import type { DocumentType } from '@synaprule/shared';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { CreatePackDialog } from '@/components/admin/policies/create-pack-dialog';
import { DocumentDrawer } from '@/components/admin/policies/document-drawer';
import { Dropzone, UploadDialog, UploadQueue } from '@/components/admin/policies/upload';
import {
  nextRetryLabel,
  usePolicyLibrary,
  type DocumentRow,
  type UploadMetadata,
} from '@/components/admin/policies/use-policy-library';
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
import { StatusBadge } from '@/components/admin/status-badge';
import { useSession } from '@/components/shell/session-context';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { Progress } from '@/components/ui/primitives';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { policiesApi } from '@/lib/api/endpoints';
import { consumeQueryFlag } from '@/lib/form';
import { formatBytes, formatDate } from '@/lib/format';
import { documentDisplayStatus, isDocumentInFlight, type DisplayStatus } from '@/lib/status';

type StatusFilter = 'all' | Extract<DisplayStatus, 'queued' | 'processing' | 'completed' | 'failed'>;
type DateFilter = 'all' | '7' | '30' | '90';

export default function PoliciesPage() {
  const { isTenantAdmin } = useSession();
  const { packs, documents, jobs, upload, dismissJob, fileCache } = usePolicyLibrary();

  const [query, setQuery] = React.useState('');
  const [packFilter, setPackFilter] = React.useState('all');
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('all');
  const [dateFilter, setDateFilter] = React.useState<DateFilter>('all');
  const [pendingFiles, setPendingFiles] = React.useState<File[] | null>(null);
  const [retryContext, setRetryContext] = React.useState<{
    policyPackId: string;
    title: string;
    documentType: DocumentType;
    versionLabel: string;
  } | null>(null);
  const [packDialogOpen, setPackDialogOpen] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DocumentRow | null>(null);
  const uploadInputRef = React.useRef<HTMLInputElement>(null);
  const retryInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (consumeQueryFlag('upload') && isTenantAdmin) {
      window.setTimeout(() => document.getElementById('policy-upload')?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }, [isTenantAdmin]);

  const packList = React.useMemo(() => packs.data ?? [], [packs.data]);
  const rows = React.useMemo(() => documents.data ?? [], [documents.data]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const since = dateFilter === 'all' ? 0 : Date.now() - Number(dateFilter) * 86_400_000;
    return rows
      .filter((row) => {
        if (packFilter !== 'all' && row.pack.id !== packFilter) return false;
        if (statusFilter !== 'all' && documentDisplayStatus(row.latest.status) !== statusFilter) return false;
        if (since && new Date(row.latest.createdAt).getTime() < since) return false;
        if (q && !row.document.title.toLowerCase().includes(q) && !row.pack.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.latest.createdAt).getTime() - new Date(a.latest.createdAt).getTime());
  }, [rows, query, packFilter, statusFilter, dateFilter]);

  const stats = React.useMemo(() => {
    const by = (s: DisplayStatus) => rows.filter((r) => documentDisplayStatus(r.latest.status) === s).length;
    return {
      total: rows.length,
      inFlight: rows.filter((r) => isDocumentInFlight(r.latest.status)).length,
      completed: by('completed'),
      failed: by('failed'),
      clauses: rows.reduce((sum, r) => sum + (r.latest.status === 'INDEXED' || r.latest.status === 'PUBLISHED' ? r.latest.clauseCount : 0), 0),
    };
  }, [rows]);

  const selected = rows.find((r) => r.document.id === selectedId) ?? null;
  const loading = packs.initialLoading || (packs.data !== undefined && documents.initialLoading);
  const loadError = packs.error ?? documents.error;

  async function startUploads(items: Array<{ file: File; meta: UploadMetadata }>) {
    const results = await Promise.all(items.map((item) => upload(item.file, item.meta)));
    const failures = results.filter((r) => !r.ok);
    const ok = results.length - failures.length;
    if (ok > 0) {
      toast.success(ok === 1 ? 'Document uploaded' : `${ok} documents uploaded`, {
        description: 'Parsing and indexing run in the background. Status updates live.',
      });
    }
    for (const failure of failures) {
      if (!failure.ok) toast.error('Upload failed', { description: failure.error });
    }
  }

  function requestRetry(row: DocumentRow) {
    const context = {
      policyPackId: row.pack.id,
      title: row.document.title,
      documentType: row.document.documentType,
      versionLabel: nextRetryLabel(row.latest.versionLabel, row.document.versions.map((v) => v.versionLabel)),
    };
    setSelectedId(null);
    const cached = fileCache.get(row.latest.id);
    if (cached) {
      void startUploads([{ file: cached, meta: context }]);
      return;
    }
    // The original bytes are not kept in the browser: ask for the file again.
    setRetryContext(context);
    retryInputRef.current?.click();
  }

  async function confirmDeleteDocument() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await policiesApi.deleteDocument(target.document.id);
      documents.mutate((prev) => (prev ?? []).filter((r) => r.document.id !== target.document.id));
      if (selectedId === target.document.id) {
        setSelectedId(null);
      }
      toast.success('Document deleted', {
        description: `${target.document.title} and its extracted clauses were removed.`,
      });
    } catch (err) {
      toast.error('Could not delete document', { description: describeApiError(err) });
      throw err;
    }
  }

  const filtersActive = query !== '' || packFilter !== 'all' || statusFilter !== 'all' || dateFilter !== 'all';

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Policies"
        meta={<DataSourcePill source="live" />}
        description="Upload SOPs and regulations, follow them through parsing and indexing, and inspect the clauses rules and coaching cite."
        actions={
          isTenantAdmin ? (
            <>
              <Button variant="outline" onClick={() => setPackDialogOpen(true)}>
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                New policy pack
              </Button>
              <Button
                onClick={() => {
                  document.getElementById('policy-upload')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  uploadInputRef.current?.click();
                }}
                disabled={packList.length === 0}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Upload documents
              </Button>
            </>
          ) : undefined
        }
      />

      <StatStrip
        loading={loading}
        items={[
          { label: 'Documents', value: stats.total, icon: FileStack, hint: `${packList.length} policy pack${packList.length === 1 ? '' : 's'}` },
          { label: 'In progress', value: stats.inFlight, icon: Loader2, tone: stats.inFlight ? 'default' : 'muted' },
          { label: 'Completed', value: stats.completed, icon: CheckCircle2, tone: 'success', hint: `${stats.clauses} clauses indexed` },
          { label: 'Failed', value: stats.failed, icon: XCircle, tone: stats.failed ? 'danger' : 'default' },
        ]}
      />

      {isTenantAdmin ? (
        <div id="policy-upload" className="grid scroll-mt-24 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Panel title="Upload documents" description="Each file is checked for a valid PDF or DOCX format, stored in object storage, then queued for parsing and indexing." bodyClassName="px-5 pb-5">
            <Dropzone
              inputRef={uploadInputRef}
              disabled={packList.length === 0}
              disabledReason={packs.data && packList.length === 0 ? 'Create a policy pack first. Documents always belong to a pack.' : undefined}
              onFiles={(files) => {
                setRetryContext(null);
                setPendingFiles(files);
              }}
            />
          </Panel>
          <Panel
            title="Processing activity"
            description="Live status for uploads in this session"
            className="flex flex-col"
            bodyClassName="min-h-[180px] flex-1 border-t"
          >
            <UploadQueue jobs={jobs} onDismiss={dismissJob} />
          </Panel>
        </div>
      ) : null}

      <Panel
        title="Document library"
        description={documents.data ? `${filtered.length} of ${rows.length} shown` : undefined}
        toolbar={
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <SearchInput value={query} onChange={setQuery} label="Search documents" placeholder="Search title or pack" className="lg:w-64" />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:flex">
              <Select aria-label="Filter by policy pack" value={packFilter} onChange={(e) => setPackFilter(e.target.value)} className="h-8 lg:w-52">
                <option value="all">All policy packs</option>
                {packList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select aria-label="Filter by processing status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className="h-8 lg:w-40">
                <option value="all">Any status</option>
                <option value="queued">Queued</option>
                <option value="processing">Processing</option>
                <option value="completed">Completed</option>
                <option value="failed">Failed</option>
              </Select>
              <Select aria-label="Filter by upload date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value as DateFilter)} className="h-8 lg:w-40">
                <option value="all">Any time</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </Select>
            </div>
          </div>
        }
      >
        {loading ? (
          <TableSkeleton columns={6} />
        ) : loadError ? (
          <ErrorState message={describeApiError(loadError)} onRetry={() => void (packs.error ? packs.reload() : documents.reload())} />
        ) : packList.length === 0 ? (
          <EmptyState
            icon={FolderPlus}
            title="Create your first policy pack"
            description="A policy pack groups related SOPs and regulations, for example “AML & KYC Procedures”. Upload documents into it next."
            action={
              isTenantAdmin ? (
                <Button onClick={() => setPackDialogOpen(true)}>
                  <FolderPlus className="h-4 w-4" aria-hidden="true" />
                  New policy pack
                </Button>
              ) : undefined
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={FileStack}
            title="No documents uploaded yet"
            description="Drop a PDF or DOCX above. SynapRule extracts numbered clauses so rules and coaching can cite them."
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No documents match these filters"
            action={
              filtersActive ? (
                <Button variant="outline" size="sm" onClick={() => { setQuery(''); setPackFilter('all'); setStatusFilter('all'); setDateFilter('all'); }}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Document</TableHead>
                  <TableHead className="hidden md:table-cell">Policy pack</TableHead>
                  <TableHead className="hidden sm:table-cell">Uploaded</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">Size</TableHead>
                  <TableHead className="hidden xl:table-cell text-right">Clauses</TableHead>
                  <TableHead className="min-w-[150px]">Processing status</TableHead>
                  <TableHead className="w-12">
                    <span className="visually-hidden">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => {
                  const display = documentDisplayStatus(row.latest.status);
                  const inFlight = isDocumentInFlight(row.latest.status);
                  return (
                    <TableRow key={row.document.id} interactive onClick={() => setSelectedId(row.document.id)}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-[10px] font-semibold text-muted-foreground">
                            {row.latest.format}
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              className="block max-w-[320px] truncate text-left font-medium hover:underline"
                              onClick={(e) => { e.stopPropagation(); setSelectedId(row.document.id); }}
                            >
                              {row.document.title}
                            </button>
                            <p className="text-xs text-muted-foreground">
                              <span className="font-mono">v{row.latest.versionLabel}</span>
                              {row.document.versions.length > 1 ? `, ${row.document.versions.length} versions` : ''}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{row.pack.name}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">{formatDate(row.latest.createdAt)}</TableCell>
                      <TableCell className="tabular hidden whitespace-nowrap text-right text-muted-foreground lg:table-cell">{formatBytes(row.latest.fileSizeBytes)}</TableCell>
                      <TableCell className="tabular hidden text-right xl:table-cell">{display === 'completed' ? row.latest.clauseCount : '—'}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1.5">
                          {display === 'failed' && row.latest.errorMessage ? (
                            <Tooltip content={row.latest.errorMessage}>
                              <span tabIndex={0} className="w-fit">
                                <StatusBadge status={display} />
                              </span>
                            </Tooltip>
                          ) : (
                            <StatusBadge status={display} className="w-fit" />
                          )}
                          {inFlight ? <Progress size="xs" label={`Processing ${row.document.title}`} className="max-w-[120px]" /> : null}
                        </div>
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.document.title}`}>
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setSelectedId(row.document.id)}>
                              <Eye aria-hidden="true" /> View details
                            </DropdownMenuItem>
                            {display === 'failed' && isTenantAdmin ? (
                              <DropdownMenuItem onSelect={() => requestRetry(row)}>
                                <RotateCcw aria-hidden="true" /> Retry processing
                              </DropdownMenuItem>
                            ) : null}
                            {isTenantAdmin ? (
                              <DropdownMenuItem tone="danger" onSelect={() => setDeleteTarget(row)}>
                                <Trash2 aria-hidden="true" /> Delete
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <input
        ref={retryInputRef}
        type="file"
        accept=".pdf,.docx"
        className="hidden"
        aria-label="Choose the file to re-upload"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) setPendingFiles([file]);
        }}
      />

      <UploadDialog
        files={pendingFiles}
        packs={packList}
        defaultPackId={packFilter !== 'all' ? packFilter : undefined}
        fixed={retryContext ?? undefined}
        onOpenChange={(open) => {
          if (!open) {
            setPendingFiles(null);
            setRetryContext(null);
          }
        }}
        onSubmit={(items) => void startUploads(items)}
      />

      <CreatePackDialog
        open={packDialogOpen}
        onOpenChange={setPackDialogOpen}
        onCreated={(pack) => packs.mutate((prev) => [pack, ...(prev ?? [])])}
      />

      <DocumentDrawer
        row={selected}
        canRetry={isTenantAdmin}
        canDelete={isTenantAdmin}
        onOpenChange={(open) => (!open ? setSelectedId(null) : undefined)}
        onRetry={requestRetry}
        onDelete={(row) => setDeleteTarget(row)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title="Delete policy document?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.document.title}" (${deleteTarget.document.versions.length} version${deleteTarget.document.versions.length === 1 ? '' : 's'}) and all extracted clauses? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete document"
        tone="danger"
        onConfirm={() => confirmDeleteDocument()}
      />
    </section>
  );
}
