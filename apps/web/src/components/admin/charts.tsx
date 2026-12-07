'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * Budget meter — status colors are reserved and always paired with icon + label
 * ------------------------------------------------------------------------- */

export type MeterState = 'ok' | 'warning' | 'critical';

export function meterState(fraction: number, warnAt = 0.8): MeterState {
  if (fraction >= 1) return 'critical';
  if (fraction >= warnAt) return 'warning';
  return 'ok';
}

const METER_META: Record<MeterState, { bar: string; text: string; label: string; icon: React.ComponentType<{ className?: string }> }> = {
  ok: { bar: 'bg-success', text: 'text-success', label: 'Within budget', icon: CheckCircle2 },
  warning: { bar: 'bg-warning', text: 'text-warning', label: 'Approaching limit', icon: AlertTriangle },
  critical: { bar: 'bg-danger', text: 'text-danger', label: 'Limit reached', icon: OctagonAlert },
};

export function BudgetMeter({
  label,
  used,
  limit,
  format,
  warnAt = 0.8,
}: {
  label: string;
  used: number;
  limit: number;
  format: (n: number) => string;
  warnAt?: number;
}) {
  const fraction = limit > 0 ? used / limit : used > 0 ? 1 : 0;
  const state = meterState(fraction, warnAt);
  const meta = METER_META[state];
  const Icon = meta.icon;
  const remaining = Math.max(limit - used, 0);
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-medium">{label}</p>
        <p className={cn('flex items-center gap-1 text-xs font-medium', meta.text)}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {meta.label}
        </p>
      </div>
      <div
        role="meter"
        aria-label={`${label} used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={`${format(used)} of ${format(limit)} (${Math.round(fraction * 100)}%)`}
        className="relative h-2.5 overflow-hidden rounded-full bg-[hsl(220_16%_92%)]"
      >
        <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', meta.bar)} style={{ width: `${Math.min(fraction, 1) * 100}%` }} />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-[2px] bg-card"
          style={{ left: `calc(${warnAt * 100}% - 1px)` }}
          title={`Warning at ${Math.round(warnAt * 100)}%`}
        />
      </div>
      <dl className="grid grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Consumed</dt>
          <dd className="tabular mt-0.5 text-[13px] font-semibold">{format(used)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Remaining</dt>
          <dd className="tabular mt-0.5 text-[13px] font-semibold">{format(remaining)}</dd>
        </div>
        <div className="text-right">
          <dt className="text-muted-foreground">Limit</dt>
          <dd className="tabular mt-0.5 text-[13px] font-semibold">{format(limit)}</dd>
        </div>
      </dl>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Column chart — single series, with a reference line (e.g. daily budget)
 * ------------------------------------------------------------------------- */

export interface ColumnDatum {
  label: string;
  /** Short axis label (e.g. day of month). */
  tick: string;
  value: number;
}

export function ColumnChart({
  data,
  reference,
  format,
  title,
  height = 160,
}: {
  data: ColumnDatum[];
  reference?: { value: number; label: string };
  format: (n: number) => string;
  title: string;
  height?: number;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), reference?.value ?? 0, 0.01) * 1.12;
  const y = (v: number) => (v / max) * height;
  const last = data.length - 1;

  return (
    <figure className="space-y-2">
      <div className="relative" style={{ height: height + 22 }}>
        {/* baseline + reference line */}
        <div className="absolute inset-x-0 border-t border-[hsl(220_16%_88%)]" style={{ top: height }} aria-hidden="true" />
        {reference ? (
          <div className="absolute inset-x-0" style={{ top: height - y(reference.value) }} aria-hidden="true">
            <div className="border-t border-[hsl(217_13%_55%)]" />
            <span className="absolute -top-[18px] right-0 rounded bg-card px-1 text-[11px] text-muted-foreground">{reference.label}</span>
          </div>
        ) : null}
        <div className="absolute inset-x-0 top-0 flex items-end justify-between gap-[2px]" style={{ height }} onMouseLeave={() => setHover(null)}>
          {data.map((d, i) => {
            const over = reference ? d.value > reference.value : false;
            const active = hover === i;
            return (
              <button
                key={d.label}
                type="button"
                className="group relative flex h-full flex-1 items-end justify-center focus-visible:outline-none"
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${d.label}: ${format(d.value)}${over ? ', above daily budget' : ''}`}
              >
                <span
                  className={cn(
                    'block w-full max-w-[24px] rounded-t-[4px] transition-[opacity,background-color]',
                    over ? 'bg-warning' : 'bg-primary',
                    hover !== null && !active ? 'opacity-45' : 'opacity-100',
                    'group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2',
                  )}
                  style={{ height: Math.max(y(d.value), 2) }}
                />
                {i === last && hover === null ? (
                  <span className="tabular absolute whitespace-nowrap text-[11px] font-medium text-foreground" style={{ bottom: y(d.value) + 4 }}>
                    {format(d.value)}
                  </span>
                ) : null}
                {active ? (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] text-white shadow-raised"
                    style={{ bottom: y(d.value) + 8 }}
                  >
                    <span className="block text-white/70">{d.label}</span>
                    <span className="tabular font-semibold">{format(d.value)}</span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="absolute inset-x-0 flex justify-between gap-[2px]" style={{ top: height + 6 }} aria-hidden="true">
          {data.map((d, i) => (
            <span key={d.label} className="flex-1 text-center text-[10px] text-muted-foreground">
              {i % 2 === last % 2 ? d.tick : ''}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="visually-hidden">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <td>{d.label}</td>
                <td>{format(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}

/* ----------------------------------------------------------------------------
 * Ranked bar list — single series, value at the tip
 * ------------------------------------------------------------------------- */

export function BarList({
  items,
  format = (n) => String(n),
  label,
}: {
  items: Array<{ key: string; label: React.ReactNode; value: number }>;
  format?: (n: number) => string;
  label: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <span className="truncate text-[13px]">{item.label}</span>
          <span className="tabular text-[13px] font-semibold">{format(item.value)}</span>
          <span className="col-span-2 h-2 overflow-hidden rounded-full bg-[hsl(220_16%_94%)]" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${(item.value / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
