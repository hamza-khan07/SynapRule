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
        className="relative h-2.5 overflow-hidden rounded-full bg-track"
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
        <div className="absolute inset-x-0 border-t border-border" style={{ top: height }} aria-hidden="true" />
        {reference ? (
          <div className="absolute inset-x-0" style={{ top: height - y(reference.value) }} aria-hidden="true">
            <div className="border-t border-dashed border-muted-foreground/60" />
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
                    over ? 'bg-warning' : 'bg-gradient-to-t from-brand to-brand-violet',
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
                    className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md bg-tooltip px-2 py-1 text-[11px] text-tooltip-foreground shadow-raised"
                    style={{ bottom: y(d.value) + 8 }}
                  >
                    <span className="block opacity-70">{d.label}</span>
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
          <span className="col-span-2 h-2 overflow-hidden rounded-full bg-track" aria-hidden="true">
            <span className="bg-brand-gradient block h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${(item.value / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------------------
 * Area chart — single series over time, crosshair + tooltip on hover/focus
 * ------------------------------------------------------------------------- */

export interface AreaDatum {
  /** Full label for tooltips and the table view (e.g. "March 2026"). */
  label: string;
  /** Short axis label (e.g. "Mar"). */
  tick: string;
  value: number;
}

export function AreaChart({
  data,
  title,
  format = (n) => String(n),
  height = 180,
}: {
  data: AreaDatum[];
  title: string;
  format?: (n: number) => string;
  height?: number;
}) {
  const gradientId = React.useId().replace(/:/g, '');
  const [hover, setHover] = React.useState<number | null>(null);
  const width = 600;
  const padTop = 16;
  const max = Math.max(...data.map((d) => d.value), 1) * 1.15;
  const stepX = data.length > 1 ? width / (data.length - 1) : width;
  const pts = data.map((d, i) => [i * stepX, padTop + (1 - d.value / max) * (height - padTop)] as const);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const active = hover ?? data.length - 1;
  const [ax, ay] = pts[active] ?? [0, 0];
  const gridLines = [0.25, 0.5, 0.75];

  function onMove(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(ratio * (data.length - 1)))));
  }

  function onKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowRight') setHover((h) => Math.min(data.length - 1, (h ?? data.length - 1) + 1));
    else if (event.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? data.length - 1) - 1));
    else return;
    event.preventDefault();
  }

  return (
    <figure className="space-y-2">
      <div
        className="relative touch-none rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{ height }}
        tabIndex={0}
        role="img"
        aria-label={`${title}. Use left and right arrow keys to read each point.`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="hsl(var(--brand))" stopOpacity="0.28" />
              <stop offset="1" stopColor="hsl(var(--brand))" stopOpacity="0" />
            </linearGradient>
          </defs>
          {gridLines.map((g) => (
            <line key={g} x1="0" x2={width} y1={padTop + g * (height - padTop)} y2={padTop + g * (height - padTop)} stroke="hsl(var(--border))" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2={width} y1={height} y2={height} stroke="hsl(var(--border))" vectorEffect="non-scaling-stroke" />
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke="hsl(var(--brand))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {hover !== null ? (
            <line x1={ax} x2={ax} y1={padTop / 2} y2={height} stroke="hsl(var(--muted-foreground))" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />
          ) : null}
        </svg>
        {/* Point marker in HTML so it stays round when the SVG stretches. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-brand shadow-[0_0_0_4px_hsl(var(--brand)/0.18)]"
          style={{ left: `${(ax / width) * 100}%`, top: ay }}
        />
        <span
          role="status"
          className={cn(
            'pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-tooltip px-2 py-1 text-[11px] text-tooltip-foreground shadow-raised transition-opacity',
            hover === null ? 'opacity-0' : 'opacity-100',
          )}
          style={{ left: `clamp(48px, ${(ax / width) * 100}%, calc(100% - 48px))`, top: Math.max(ay - 44, -8) }}
        >
          <span className="block opacity-70">{data[active]?.label}</span>
          <span className="tabular font-semibold">{format(data[active]?.value ?? 0)}</span>
        </span>
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground" aria-hidden="true">
        {data.map((d) => (
          <span key={d.label} className="tabular">{d.tick}</span>
        ))}
      </div>
      <figcaption className="visually-hidden">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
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
 * Segment bar — part-to-whole for 2–4 parts. Every part is labelled with its
 * count, so colour never carries meaning on its own.
 * ------------------------------------------------------------------------- */

export type SegmentTone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';

const SEGMENT_FILL: Record<SegmentTone, string> = {
  brand: 'bg-brand',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-muted-foreground/45',
};

export function SegmentBar({
  segments,
  label,
  format = (n) => String(n),
}: {
  segments: Array<{ key: string; label: string; value: number; tone: SegmentTone }>;
  label: string;
  format?: (n: number) => string;
}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const visible = segments.filter((s) => s.value > 0);
  return (
    <div className="space-y-3">
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-track" role="img" aria-label={`${label}: ${segments.map((s) => `${s.label} ${format(s.value)}`).join(', ')}`}>
        {visible.map((s) => (
          <span
            key={s.key}
            title={`${s.label}: ${format(s.value)}`}
            className={cn('h-full transition-[flex-grow] duration-700 ease-out first:rounded-s-full last:rounded-e-full', SEGMENT_FILL[s.tone])}
            style={{ flexGrow: s.value, flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="space-y-2 text-[13px]">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', SEGMENT_FILL[s.tone])} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{s.label}</span>
            <span className="tabular font-semibold">{format(s.value)}</span>
            {total > 0 ? <span className="tabular w-9 text-end text-xs text-muted-foreground">{Math.round((s.value / total) * 100)}%</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
