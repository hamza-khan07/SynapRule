import type { Severity } from '@synaprule/shared';
import { Badge } from '@/components/ui/badge';
import { STATUS_META, SEVERITY_META, type DisplayStatus } from '@/lib/status';
import { cn } from '@/lib/utils';

const DOT_COLORS: Record<string, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-neutral',
  outline: 'bg-muted-foreground/50',
};

export function StatusBadge({ status, className }: { status: DisplayStatus; className?: string }) {
  const meta = STATUS_META[status];
  return (
    <Badge variant={meta.variant} className={className}>
      <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
        {meta.live ? (
          <span
            className={cn(
              'absolute inline-flex h-full w-full animate-ping rounded-full opacity-60',
              DOT_COLORS[meta.variant],
            )}
          />
        ) : null}
        <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', DOT_COLORS[meta.variant])} />
      </span>
      {meta.label}
    </Badge>
  );
}

export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const meta = SEVERITY_META[severity];
  return (
    <Badge variant={meta.variant} className={className}>
      {meta.label}
    </Badge>
  );
}
