'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { AlertTriangle, CloudOff, Database, FlaskConical, RefreshCw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/primitives';
import { Tooltip } from '@/components/ui/tooltip';
import { MODULE_HUES, SHELL_ICONS, moduleForPath } from '@/components/shell/nav-config';
import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * Page header
 * ------------------------------------------------------------------------- */

export interface PageHeaderProps {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  /** Overrides the module icon derived from the current route. Pass `null` to hide it. */
  icon?: React.ComponentType<{ className?: string }> | null;
}

/** Module identity tile: the module's icon on its own hue (see MODULE_HUES). */
export function ModuleTile({
  icon: Icon,
  hue,
  size = 'md',
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  hue: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ ['--tile-h' as string]: hue }}
      className={cn(
        'module-tile flex shrink-0 items-center justify-center',
        size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'md' ? 'h-11 w-11 rounded-xl' : 'h-12 w-12 rounded-[14px]',
        className,
      )}
    >
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
    </span>
  );
}

export function PageHeader({ title, description, actions, meta, icon }: PageHeaderProps) {
  const pathname = usePathname();
  const moduleKey = moduleForPath(pathname ?? '');
  const Icon = icon === null ? null : icon ?? (moduleKey ? SHELL_ICONS[moduleKey] : null);
  const hue = moduleKey ? MODULE_HUES[moduleKey] : 243;
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 max-w-3xl items-start gap-4">
        {Icon ? <ModuleTile icon={Icon} hue={hue} className="mt-0.5 hidden sm:flex" /> : null}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 id="page-heading" className="text-2xl font-semibold leading-8 tracking-[-0.025em]">
              {title}
            </h1>
            {meta}
          </div>
          {description ? (
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Data source indicator — makes live vs. preview data explicit on every module
 * ------------------------------------------------------------------------- */

export function DataSourcePill({ source, detail }: { source: 'live' | 'preview'; detail?: string }) {
  const live = source === 'live';
  return (
    <Tooltip
      content={
        detail ??
        (live
          ? 'Data is loaded from the SynapRule API.'
          : 'Preview data. The backend endpoint for this module is not available yet, so changes are not saved.')
      }
    >
      <span
        tabIndex={0}
        className={cn(
          'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
          live
            ? 'border-success/20 bg-success-soft text-success'
            : 'border-warning/25 bg-warning-soft text-warning',
        )}
      >
        {live ? (
          <Database className="h-3 w-3" aria-hidden="true" />
        ) : (
          <FlaskConical className="h-3 w-3" aria-hidden="true" />
        )}
        {live ? 'Live' : 'Preview data'}
      </span>
    </Tooltip>
  );
}

/* ----------------------------------------------------------------------------
 * Stat strip — one segmented panel instead of a row of identical cards
 * ------------------------------------------------------------------------- */

export interface StatItem {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'muted';
  icon?: React.ComponentType<{ className?: string }>;
}

const TONE_TILE: Record<NonNullable<StatItem['tone']>, string> = {
  default: 'bg-primary/10 text-primary',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  muted: 'bg-muted text-muted-foreground',
};

const TONE_TEXT: Record<NonNullable<StatItem['tone']>, string> = {
  default: 'text-foreground',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  muted: 'text-muted-foreground',
};

export function StatStrip({ items, loading }: { items: StatItem[]; loading?: boolean }) {
  return (
    <dl
      className={cn(
        'grid gap-px overflow-hidden rounded-xl border bg-border shadow-panel',
        items.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4',
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="group relative flex flex-col gap-1.5 bg-card px-5 py-4 transition-colors hover:bg-subtle">
            <dt className="flex items-center gap-2 text-[13px] text-muted-foreground">
              {Icon ? (
                <span className={cn('flex h-6 w-6 items-center justify-center rounded-md', TONE_TILE[item.tone ?? 'default'])}>
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              ) : null}
              {item.label}
            </dt>
            <dd className={cn('tabular text-[26px] font-semibold leading-8 tracking-[-0.03em]', TONE_TEXT[item.tone ?? 'default'])}>
              {loading ? <Skeleton className="my-1 h-6 w-16" /> : item.value}
            </dd>
            {item.hint ? <dd className="text-xs text-muted-foreground">{item.hint}</dd> : null}
          </div>
        );
      })}
    </dl>
  );
}

/* ----------------------------------------------------------------------------
 * Panel — the main content container for tables and sections
 * ------------------------------------------------------------------------- */

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  toolbar,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-card shadow-panel', className)}>
      {title || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3.5 pt-4">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-semibold leading-6 tracking-[-0.015em]">{title}</h2> : null}
            {description ? (
              <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {toolbar ? <div className="border-y bg-subtle px-5 py-2.5">{toolbar}</div> : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/* ----------------------------------------------------------------------------
 * Search input
 * ------------------------------------------------------------------------- */

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search
        className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 pe-8 ps-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Empty / error / no-results states
 * ------------------------------------------------------------------------- */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className="relative mb-4">
        <span aria-hidden="true" className="absolute -inset-3 rounded-[20px] bg-primary/[0.06] blur-md" />
        <div className="module-tile relative flex h-12 w-12 items-center justify-center rounded-[14px]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>
      <p className="text-sm font-semibold">{title}</p>
      {description ? (
        <p className="mt-1 max-w-sm text-[13px] leading-5 text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'This data could not be loaded',
  message,
  onRetry,
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  const offline = /could not be reached/i.test(message);
  const Icon = offline ? CloudOff : AlertTriangle;
  return (
    <div role="alert" className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] border border-danger/20 bg-danger-soft">
        <Icon className="h-5 w-5 text-danger" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 max-w-md text-[13px] leading-5 text-muted-foreground">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-5" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function TableSkeleton({ rows = 5, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="divide-y" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-6 px-5 py-3.5">
          {Array.from({ length: columns }).map((__, c) => (
            <Skeleton
              key={c}
              className={cn('h-4', c === 0 ? 'w-44' : c === columns - 1 ? 'ml-auto w-8' : 'w-24')}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Key/value description list used in drawers
 * ------------------------------------------------------------------------- */

export function DetailList({ items }: { items: Array<{ label: string; value: React.ReactNode }> }) {
  return (
    <dl className="divide-y overflow-hidden rounded-xl border bg-card">
      {items.map((item) => (
        <div key={item.label} className="grid grid-cols-[minmax(0,140px)_1fr] gap-4 px-4 py-2.5 text-[13px]">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 break-words font-medium">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
