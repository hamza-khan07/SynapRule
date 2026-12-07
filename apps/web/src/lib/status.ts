import type { DocumentStatus, RuleDto, RuleStatus, Severity, TenantStatus } from '@synaprule/shared';
import type { BadgeVariant } from '@/components/ui/badge';

/** The five-state status language shared by every admin module. */
export type DisplayStatus =
  | 'active'
  | 'inactive'
  | 'pending'
  | 'processing'
  | 'queued'
  | 'uploaded'
  | 'completed'
  | 'failed'
  | 'suspended'
  | 'locked'
  | 'draft'
  | 'superseded'
  | 'archived';

export interface StatusMeta {
  label: string;
  variant: BadgeVariant;
  /** Animated dot for in-flight states. */
  live?: boolean;
}

export const STATUS_META: Record<DisplayStatus, StatusMeta> = {
  active: { label: 'Active', variant: 'success' },
  inactive: { label: 'Inactive', variant: 'neutral' },
  pending: { label: 'Pending', variant: 'warning' },
  processing: { label: 'Processing', variant: 'info', live: true },
  queued: { label: 'Queued', variant: 'neutral', live: true },
  uploaded: { label: 'Uploaded', variant: 'neutral' },
  completed: { label: 'Completed', variant: 'success' },
  failed: { label: 'Failed', variant: 'danger' },
  suspended: { label: 'Suspended', variant: 'danger' },
  locked: { label: 'Locked', variant: 'warning' },
  draft: { label: 'Draft', variant: 'neutral' },
  superseded: { label: 'Superseded', variant: 'outline' },
  archived: { label: 'Archived', variant: 'outline' },
};

export function tenantDisplayStatus(status: TenantStatus): DisplayStatus {
  return status === 'ACTIVE' ? 'active' : 'suspended';
}

/**
 * Maps backend ingestion statuses (FR-1.8) onto the admin console's processing pipeline:
 * Uploaded → Queued → Processing → Completed | Failed.
 * `UPLOADED` means the file is stored and an ingestion job is enqueued (BullMQ).
 */
export function documentDisplayStatus(status: DocumentStatus): DisplayStatus {
  switch (status) {
    case 'UPLOADED':
      return 'queued';
    case 'SCANNING':
    case 'PARSING':
      return 'processing';
    case 'INDEXED':
    case 'PUBLISHED':
      return 'completed';
    case 'FAILED':
    case 'QUARANTINED':
      return 'failed';
    default:
      return 'pending';
  }
}

export function isDocumentInFlight(status: DocumentStatus): boolean {
  return status === 'UPLOADED' || status === 'SCANNING' || status === 'PARSING';
}

export const PIPELINE_STEPS = ['Uploaded', 'Queued', 'Processing', 'Completed'] as const;

/** Index of the current pipeline step for a backend document status (0-based). */
export function documentPipelineStep(status: DocumentStatus): number {
  switch (status) {
    case 'UPLOADED':
      return 1;
    case 'SCANNING':
    case 'PARSING':
      return 2;
    case 'INDEXED':
    case 'PUBLISHED':
      return 3;
    default:
      return 2;
  }
}

export function ruleDisplayStatus(status: RuleStatus): DisplayStatus {
  switch (status) {
    case 'ACTIVE':
      return 'active';
    case 'DRAFT':
      return 'draft';
    case 'SUPERSEDED':
      return 'superseded';
    default:
      return 'archived';
  }
}

/** Overall status of a rule: active if any version is enforced, otherwise its latest version's status. */
export function ruleStatus(rule: RuleDto): DisplayStatus {
  return rule.activeVersion ? 'active' : ruleDisplayStatus(rule.latestVersion.status);
}

export const SEVERITY_META: Record<Severity, { label: string; variant: BadgeVariant; rank: number }> = {
  INFO: { label: 'Info', variant: 'neutral', rank: 0 },
  LOW: { label: 'Low', variant: 'info', rank: 1 },
  MEDIUM: { label: 'Medium', variant: 'warning', rank: 2 },
  HIGH: { label: 'High', variant: 'danger', rank: 3 },
  CRITICAL: { label: 'Critical', variant: 'destructive', rank: 4 },
};
