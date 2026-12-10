'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * Skeleton
 * ------------------------------------------------------------------------- */

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-shimmer rounded-md bg-[linear-gradient(90deg,hsl(var(--muted))_0%,hsl(var(--track))_40%,hsl(var(--muted))_80%)] bg-[length:800px_100%]',
        className,
      )}
      {...props}
    />
  );
}

/* ----------------------------------------------------------------------------
 * Switch (button role="switch")
 * ------------------------------------------------------------------------- */

export interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, className, disabled, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary-solid shadow-[inset_0_0_0_1px_hsl(var(--primary-solid))]' : 'bg-track shadow-[inset_0_0_0_1px_hsl(var(--input))]',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-transform duration-200 rtl:-scale-x-100',
          checked ? 'translate-x-[17px]' : 'translate-x-[1px]',
        )}
      />
    </button>
  ),
);
Switch.displayName = 'Switch';

/* ----------------------------------------------------------------------------
 * Progress
 * ------------------------------------------------------------------------- */

export type ProgressTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

const PROGRESS_TONES: Record<ProgressTone, string> = {
  primary: 'bg-brand-gradient',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-neutral',
};

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 0–100. Omit for an indeterminate bar. */
  value?: number;
  tone?: ProgressTone;
  size?: 'xs' | 'sm' | 'md';
  label: string;
}

export function Progress({ value, tone = 'primary', size = 'sm', label, className, ...props }: ProgressProps) {
  const indeterminate = value === undefined;
  const clamped = indeterminate ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      className={cn(
        'relative w-full overflow-hidden rounded-full bg-track',
        size === 'xs' ? 'h-1' : size === 'sm' ? 'h-1.5' : 'h-2.5',
        className,
      )}
      {...props}
    >
      {indeterminate ? (
        <div
          className={cn(
            'absolute inset-y-0 left-0 w-2/5 animate-progress-indeterminate rounded-full',
            PROGRESS_TONES[tone],
          )}
        />
      ) : (
        <div
          className={cn('h-full rounded-full transition-[width] duration-500 ease-out', PROGRESS_TONES[tone])}
          style={{ width: `${clamped}%` }}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Tabs (controlled, roving focus with arrow keys)
 * ------------------------------------------------------------------------- */

export interface TabItem<T extends string> {
  value: T;
  label: React.ReactNode;
  count?: number;
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onValueChange: (value: T) => void;
  label: string;
  idBase: string;
  className?: string;
}

export function Tabs<T extends string>({ items, value, onValueChange, label, idBase, className }: TabsProps<T>) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    const item = items[next];
    if (item) {
      onValueChange(item.value);
      refs.current[next]?.focus();
    }
  }

  return (
    <div role="tablist" aria-label={label} className={cn('flex gap-5 border-b', className)}>
      {items.map((item, index) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${item.value}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel-${item.value}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(item.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              '-mb-px inline-flex items-center gap-2 border-b-2 pb-2.5 pt-1 text-[13px] font-medium transition-colors',
              selected
                ? 'border-primary-solid text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            {item.count !== undefined ? (
              <span
                className={cn(
                  'tabular rounded px-1.5 text-[11px] leading-[18px]',
                  selected ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  idBase,
  value,
  active,
  children,
  className,
}: {
  idBase: string;
  value: string;
  active: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel-${value}`}
      aria-labelledby={`${idBase}-tab-${value}`}
      className={className}
    >
      {children}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Segmented control (radiogroup)
 * ------------------------------------------------------------------------- */

export interface SegmentedProps<T extends string> {
  options: ReadonlyArray<{ value: T; label: React.ReactNode }>;
  value: T;
  onValueChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onValueChange,
  label,
  size = 'md',
  className,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex rounded-lg border bg-muted p-0.5', className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 font-medium transition-[background-color,color,box-shadow]',
              size === 'sm' ? 'h-6 text-xs' : 'h-7 text-[13px]',
              selected
                ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(16_19_43/0.1),0_0_0_1px_hsl(var(--border))]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
