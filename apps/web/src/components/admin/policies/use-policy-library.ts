'use client';

import * as React from 'react';
import type { DocumentStatus, DocumentType, DocumentVersionDto, PolicyPackDto } from '@synaprule/shared';
import { describeApiError } from '@/lib/api-client';
import { policiesApi, type PolicyDocumentSummaryDto } from '@/lib/api/endpoints';
import { isDocumentInFlight } from '@/lib/status';
import { useResource } from '@/lib/use-resource';

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // matches MAX_POLICY_FILE_BYTES in apps/api
export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx'] as const;
export const ACCEPT_ATTR =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const POLL_MS = 2500;

export interface DocumentRow {
  document: PolicyDocumentSummaryDto;
  pack: PolicyPackDto;
  latest: DocumentVersionDto;
}

export interface UploadMetadata {
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versionLabel: string;
  effectiveDate?: string;
}

export interface UploadJob {
  id: string;
  fileName: string;
  size: number;
  meta: UploadMetadata;
  progress: number;
  stage: 'uploading' | 'processing' | 'completed' | 'failed';
  status: DocumentStatus | null;
  error: string | null;
  versionId: string | null;
  startedAt: number;
}

export function validateFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return 'Only PDF and DOCX files are supported.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_FILE_BYTES) return 'Files must be 50 MB or smaller.';
  return null;
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const titled = base.charAt(0).toUpperCase() + base.slice(1);
  return titled.slice(0, 200) || 'Untitled policy';
}

/** Picks a version label that does not collide with the document's existing labels (max 32 chars). */
export function nextRetryLabel(base: string, existing: readonly string[]): string {
  const root = base.replace(/-retry-\d+$/, '').slice(0, 24);
  for (let i = 1; i < 100; i += 1) {
    const candidate = `${root}-retry-${i}`;
    if (!existing.includes(candidate)) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`.slice(0, 32);
}

export function usePolicyLibrary() {
  const packs = useResource(() => policiesApi.listPacks(), []);
  const packList = packs.data;

  const documents = useResource<DocumentRow[]>(
    packList
      ? async () => {
          const perPack = await Promise.all(
            packList.map(async (pack) => {
              const docs = await policiesApi.listDocuments(pack.id);
              return docs
                .filter((d) => d.versions.length > 0)
                .map((document) => ({ document, pack, latest: document.versions[0] as DocumentVersionDto }));
            }),
          );
          return perPack.flat();
        }
      : null,
    [packList],
  );

  const mutateDocuments = documents.mutate;
  const [jobs, setJobs] = React.useState<UploadJob[]>([]);
  const fileCache = React.useRef(new Map<string, File>());

  const updateVersion = React.useCallback(
    (version: DocumentVersionDto) => {
      mutateDocuments((prev) =>
        (prev ?? []).map((row) =>
          row.latest.id === version.id
            ? {
                ...row,
                latest: version,
                document: {
                  ...row.document,
                  versions: row.document.versions.map((v) => (v.id === version.id ? version : v)),
                },
              }
            : row,
        ),
      );
      setJobs((prev) =>
        prev.map((job) =>
          job.versionId === version.id
            ? {
                ...job,
                status: version.status,
                stage: isDocumentInFlight(version.status)
                  ? 'processing'
                  : version.status === 'FAILED' || version.status === 'QUARANTINED'
                    ? 'failed'
                    : 'completed',
                error: version.errorMessage,
              }
            : job,
        ),
      );
    },
    [mutateDocuments],
  );

  // Live status: poll every in-flight version until it reaches a terminal state.
  const inFlightIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const row of documents.data ?? []) if (isDocumentInFlight(row.latest.status)) ids.add(row.latest.id);
    for (const job of jobs) if (job.stage === 'processing' && job.versionId) ids.add(job.versionId);
    return Array.from(ids).sort();
  }, [documents.data, jobs]);
  const inFlightKey = inFlightIds.join(',');

  React.useEffect(() => {
    if (!inFlightKey) return;
    const ids = inFlightKey.split(',');
    let cancelled = false;
    const tick = async () => {
      const results = await Promise.allSettled(ids.map((id) => policiesApi.getVersionStatus(id)));
      if (cancelled) return;
      for (const result of results) if (result.status === 'fulfilled') updateVersion(result.value);
    };
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [inFlightKey, updateVersion]);

  const upload = React.useCallback(
    async (file: File, meta: UploadMetadata) => {
      const id = crypto.randomUUID();
      setJobs((prev) => [
        {
          id,
          fileName: file.name,
          size: file.size,
          meta,
          progress: 0,
          stage: 'uploading',
          status: null,
          error: null,
          versionId: null,
          startedAt: Date.now(),
        },
        ...prev,
      ]);
      const patch = (changes: Partial<UploadJob>) =>
        setJobs((prev) => prev.map((job) => (job.id === id ? { ...job, ...changes } : job)));

      try {
        const result = await policiesApi.upload(
          { file, ...meta },
          { onProgress: (fraction) => patch({ progress: fraction }) },
        );
        fileCache.current.set(result.version.id, file);
        patch({ progress: 1, stage: 'processing', status: result.version.status, versionId: result.version.id });

        const pack = packList?.find((p) => p.id === meta.policyPackId);
        mutateDocuments((prev) => {
          const rows = prev ?? [];
          const existing = rows.find((row) => row.document.id === result.documentId);
          if (existing) {
            return rows.map((row) =>
              row.document.id === result.documentId
                ? {
                    ...row,
                    latest: result.version,
                    document: { ...row.document, versions: [result.version, ...row.document.versions] },
                  }
                : row,
            );
          }
          if (!pack) return rows;
          return [
            {
              pack,
              latest: result.version,
              document: {
                id: result.documentId,
                tenantId: result.version.tenantId,
                policyPackId: pack.id,
                title: meta.title,
                documentType: meta.documentType,
                versions: [result.version],
              },
            },
            ...rows,
          ];
        });
        return { ok: true as const };
      } catch (err) {
        const message = describeApiError(err);
        patch({ stage: 'failed', error: message });
        return { ok: false as const, error: message };
      }
    },
    [mutateDocuments, packList],
  );

  const dismissJob = React.useCallback((id: string) => {
    setJobs((prev) => prev.filter((job) => job.id !== id));
  }, []);

  return { packs, documents, jobs, upload, dismissJob, fileCache: fileCache.current };
}
