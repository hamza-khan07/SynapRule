import { Check, X } from 'lucide-react';
import type { DocumentStatus } from '@synaprule/shared';
import { PIPELINE_STEPS, documentPipelineStep } from '@/lib/status';
import { cn } from '@/lib/utils';

/**
 * Horizontal Uploaded → Queued → Processing → Completed stepper for a document version.
 * `uploading` renders the client-side byte-transfer stage before the API has responded.
 */
export function PipelineSteps({
  status,
  uploading = false,
  compact = false,
}: {
  status: DocumentStatus | null;
  uploading?: boolean;
  compact?: boolean;
}) {
  const failed = status === 'FAILED' || status === 'QUARANTINED';
  const current = uploading || !status ? 0 : documentPipelineStep(status);
  const done = status === 'INDEXED' || status === 'PUBLISHED';

  return (
    <ol className={cn('flex items-center', compact ? 'gap-1' : 'gap-1.5')} aria-label="Processing pipeline">
      {PIPELINE_STEPS.map((label, index) => {
        const complete = done ? true : index < current;
        const active = !done && index === current;
        const isFailedStep = failed && index === current;
        return (
          <li key={label} className="flex min-w-0 items-center gap-1.5">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={cn('h-px w-4 shrink-0 sm:w-6', complete || active ? 'bg-primary/50' : 'bg-border')}
              />
            ) : null}
            <span
              className={cn(
                'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                isFailedStep
                  ? 'border-danger bg-danger text-white dark:text-background'
                  : complete
                    ? 'border-primary-solid bg-primary-solid text-white'
                    : active
                      ? 'border-primary bg-info-soft text-primary'
                      : 'border-border bg-card text-muted-foreground',
              )}
              aria-hidden="true"
            >
              {isFailedStep ? (
                <X className="h-2.5 w-2.5" />
              ) : complete ? (
                <Check className="h-2.5 w-2.5" />
              ) : active ? (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              ) : null}
            </span>
            <span
              className={cn(
                'truncate text-xs',
                compact && 'hidden xl:inline',
                isFailedStep ? 'font-medium text-danger' : active ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              {isFailedStep ? 'Failed' : label}
              <span className="visually-hidden">
                {isFailedStep ? ' (failed)' : complete ? ' (done)' : active ? ' (in progress)' : ' (pending)'}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
