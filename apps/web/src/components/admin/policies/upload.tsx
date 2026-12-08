'use client';

import * as React from 'react';
import { CheckCircle2, FileText, FileUp, Loader2, UploadCloud, X, XCircle } from 'lucide-react';
import { DocumentType, type DocumentType as DocumentTypeT, type PolicyPackDto } from '@synaprule/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Progress } from '@/components/ui/primitives';
import { formatBytes, humanizeEnum } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PipelineSteps } from './pipeline';
import {
  ACCEPT_ATTR,
  titleFromFileName,
  validateFile,
  type UploadJob,
  type UploadMetadata,
} from './use-policy-library';

/* ----------------------------------------------------------------------------
 * Dropzone
 * ------------------------------------------------------------------------- */

export function Dropzone({
  disabled,
  disabledReason,
  onFiles,
  inputRef: externalRef,
}: {
  disabled?: boolean;
  disabledReason?: string;
  onFiles: (files: File[]) => void;
  inputRef?: React.RefObject<HTMLInputElement>;
}) {
  const internalRef = React.useRef<HTMLInputElement>(null);
  const inputRef = externalRef ?? internalRef;
  const [dragging, setDragging] = React.useState(false);
  const depth = React.useRef(0);

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length) onFiles(files);
  }

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current += 1;
        if (!disabled) setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current -= 1;
        if (depth.current <= 0) setDragging(false);
      }}
      onDrop={handleDrop}
      className={cn(
        'relative flex flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed px-6 py-9 text-center transition-[background-color,border-color]',
        disabled
          ? 'border-border bg-muted/40'
          : dragging
            ? 'border-primary bg-info-soft'
            : 'border-[hsl(220_14%_80%)] bg-[hsl(220_20%_98.5%)] hover:border-[hsl(230_40%_70%)]',
      )}
    >
      <div
        className={cn(
          'mb-3 flex h-11 w-11 items-center justify-center rounded-xl border bg-card shadow-panel transition-transform',
          dragging && 'scale-110 border-primary/40',
        )}
      >
        <UploadCloud className={cn('h-5 w-5', dragging ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
      </div>
      <p className="text-sm font-medium">{dragging ? 'Drop to upload' : 'Drag policy documents here'}</p>
      <p className="mt-1 text-[13px] text-muted-foreground">PDF or DOCX, up to 50 MB each. Clauses are extracted and indexed automatically.</p>
      <Button
        variant="outline"
        size="sm"
        className="mt-4"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
        Browse files
      </Button>
      {disabled && disabledReason ? <p className="mt-3 text-xs text-muted-foreground">{disabledReason}</p> : null}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="hidden"
        aria-label="Choose policy documents to upload"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Upload details dialog
 * ------------------------------------------------------------------------- */

interface Draft {
  key: string;
  file: File;
  title: string;
  error: string | null;
  titleError: string | null;
}

export function UploadDialog({
  files,
  packs,
  defaultPackId,
  fixed,
  onOpenChange,
  onSubmit,
}: {
  files: File[] | null;
  packs: PolicyPackDto[];
  defaultPackId?: string;
  /** For retries: lock pack/title/type and preset the version label. */
  fixed?: { policyPackId: string; title: string; documentType: DocumentTypeT; versionLabel: string };
  onOpenChange: (open: boolean) => void;
  onSubmit: (items: Array<{ file: File; meta: UploadMetadata }>) => void;
}) {
  const open = files !== null;
  const idBase = React.useId();
  const [drafts, setDrafts] = React.useState<Draft[]>([]);
  const [packId, setPackId] = React.useState('');
  const [docType, setDocType] = React.useState<DocumentTypeT>(DocumentType.POLICY);
  const [versionLabel, setVersionLabel] = React.useState('1.0');
  const [effectiveDate, setEffectiveDate] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!files) return;
    setDrafts(
      files.map((file, i) => ({
        key: `${file.name}-${i}`,
        file,
        title: fixed?.title ?? titleFromFileName(file.name),
        error: validateFile(file),
        titleError: null,
      })),
    );
    setPackId(fixed?.policyPackId ?? defaultPackId ?? packs[0]?.id ?? '');
    setDocType(fixed?.documentType ?? DocumentType.POLICY);
    setVersionLabel(fixed?.versionLabel ?? '1.0');
    setEffectiveDate('');
    setFormError(null);
  }, [files, fixed, defaultPackId, packs]);

  const valid = drafts.filter((d) => !d.error);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!packId) {
      setFormError('Choose the policy pack these documents belong to.');
      return;
    }
    const label = versionLabel.trim();
    if (label.length < 1 || label.length > 32) {
      setFormError('Version label must be 1–32 characters.');
      return;
    }
    let hasTitleError = false;
    const checked = drafts.map((d) => {
      const t = d.title.trim();
      const titleError = d.error ? null : t.length < 2 || t.length > 200 ? 'Title must be 2–200 characters.' : null;
      if (titleError) hasTitleError = true;
      return { ...d, titleError };
    });
    setDrafts(checked);
    if (hasTitleError || valid.length === 0) return;
    onSubmit(
      checked
        .filter((d) => !d.error)
        .map((d) => ({
          file: d.file,
          meta: {
            policyPackId: packId,
            title: d.title.trim(),
            documentType: docType,
            versionLabel: label,
            effectiveDate: effectiveDate || undefined,
          },
        })),
    );
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{fixed ? 'Retry processing' : `Upload ${files?.length === 1 ? 'document' : `${files?.length ?? 0} documents`}`}</DialogTitle>
            <DialogDescription>
              {fixed
                ? 'The file is uploaded again as a new version of the same document and re-processed.'
                : 'Uploading the same title into the same pack adds a new version of that document.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5 pb-6">
            <ul className="divide-y rounded-lg border">
              {drafts.map((d, index) => (
                <li key={d.key} className="flex items-start gap-3 px-3.5 py-3">
                  <span
                    className={cn(
                      'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold',
                      d.error ? 'border-danger/20 bg-danger-soft text-danger' : 'bg-muted/50 text-muted-foreground',
                    )}
                    aria-hidden="true"
                  >
                    {d.file.name.split('.').pop()?.toUpperCase().slice(0, 4)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{d.file.name}</span>
                      <span className="tabular shrink-0">{formatBytes(d.file.size)}</span>
                    </p>
                    {d.error ? (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-danger">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> {d.error} This file will be skipped.
                      </p>
                    ) : (
                      <Field id={`${idBase}-title-${index}`} label="Document title" error={d.titleError}>
                        {(p) => (
                          <Input
                            {...p}
                            disabled={Boolean(fixed)}
                            value={d.title}
                            onChange={(e) =>
                              setDrafts((prev) => prev.map((x) => (x.key === d.key ? { ...x, title: e.target.value, titleError: null } : x)))
                            }
                          />
                        )}
                      </Field>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${idBase}-pack`} label="Policy pack" required error={formError && !packId ? formError : null}>
                {(p) => (
                  <Select {...p} disabled={Boolean(fixed)} value={packId} onChange={(e) => { setPackId(e.target.value); setFormError(null); }}>
                    {packs.length === 0 ? <option value="">No packs yet</option> : null}
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id={`${idBase}-type`} label="Document type">
                {(p) => (
                  <Select {...p} disabled={Boolean(fixed)} value={docType} onChange={(e) => setDocType(e.target.value as DocumentTypeT)}>
                    {Object.values(DocumentType).map((t) => (
                      <option key={t} value={t}>
                        {t === 'SOP' ? 'SOP' : humanizeEnum(t)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                id={`${idBase}-label`}
                label="Version label"
                hint="Must be unique per document."
                error={formError && packId ? formError : null}
              >
                {(p) => (
                  <Input {...p} className="font-mono text-[13px]" value={versionLabel} onChange={(e) => { setVersionLabel(e.target.value); setFormError(null); }} />
                )}
              </Field>
              <Field id={`${idBase}-date`} label="Effective date" optional>
                {(p) => <Input {...p} type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />}
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={valid.length === 0 || packs.length === 0}>
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {fixed ? 'Upload and retry' : `Upload ${valid.length === 1 ? 'document' : `${valid.length} documents`}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------------------------------------------------------------
 * Upload activity (session queue)
 * ------------------------------------------------------------------------- */

export function UploadQueue({ jobs, onDismiss }: { jobs: UploadJob[]; onDismiss: (id: string) => void }) {
  if (jobs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
        <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <p className="mt-2 text-[13px] font-medium">No uploads in this session</p>
        <p className="mt-1 max-w-[240px] text-xs leading-4 text-muted-foreground">
          Files you upload appear here with live progress through parsing and indexing.
        </p>
      </div>
    );
  }
  return (
    <ul className="divide-y" aria-live="polite">
      {jobs.map((job) => (
        <li key={job.id} className="space-y-2.5 px-5 py-3.5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5">
              {job.stage === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-success" aria-label="Completed" />
              ) : job.stage === 'failed' ? (
                <XCircle className="h-4 w-4 text-danger" aria-label="Failed" />
              ) : (
                <Loader2 className="h-4 w-4 animate-spin text-primary" aria-label="In progress" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">{job.meta.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {job.fileName} · {formatBytes(job.size)}
              </p>
            </div>
            {job.stage === 'completed' || job.stage === 'failed' ? (
              <button
                type="button"
                onClick={() => onDismiss(job.id)}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label={`Dismiss ${job.meta.title}`}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {job.stage === 'uploading' ? (
            <div className="space-y-1.5 pl-7">
              <Progress value={job.progress * 100} label={`Uploading ${job.fileName}`} />
              <p className="tabular text-xs text-muted-foreground">Uploading… {Math.round(job.progress * 100)}%</p>
            </div>
          ) : job.stage === 'failed' && !job.versionId ? (
            <p className="pl-7 text-xs text-danger">{job.error}</p>
          ) : (
            <div className="space-y-1.5 pl-7">
              <PipelineSteps status={job.status} compact />
              {job.stage === 'processing' ? <Progress label={`Processing ${job.fileName}`} size="xs" /> : null}
              {job.stage === 'failed' && job.error ? <p className="text-xs text-danger">{job.error}</p> : null}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
