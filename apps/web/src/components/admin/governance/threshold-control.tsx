'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Bounds enforced by `UpdateAiGovernanceSettingsRequestSchema`. */
export const THRESHOLD_MIN = 0.1;
export const THRESHOLD_MAX = 0.99;

const PRESETS: Array<{ value: number; label: string; hint: string }> = [
  { value: 0.6, label: 'Lenient', hint: 'Fewer reviews, more automated verdicts' },
  { value: 0.7, label: 'Balanced', hint: 'Platform default' },
  { value: 0.85, label: 'Strict', hint: 'More verdicts go to a reviewer' },
];

export function thresholdLabel(value: number): string {
  if (value < 0.65) return 'Lenient';
  if (value < 0.8) return 'Balanced';
  return 'Strict';
}

/**
 * Confidence threshold editor: a range slider and a numeric percentage input bound to the
 * same value, presets, and a band showing which verdicts are automated vs. routed to review.
 */
export function ThresholdControl({
  id,
  value,
  onChange,
  error,
  disabled,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
  error?: string;
  disabled?: boolean;
}) {
  const percent = Math.round(value * 100);
  const [text, setText] = React.useState(String(percent));
  React.useEffect(() => setText(String(percent)), [percent]);

  function commitText(raw: string) {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) {
      setText(String(percent));
      return;
    }
    const clamped = Math.min(Math.max(n, THRESHOLD_MIN * 100), THRESHOLD_MAX * 100);
    onChange(Math.round(clamped) / 100);
    setText(String(Math.round(clamped)));
  }

  const fill = ((value - THRESHOLD_MIN) / (THRESHOLD_MAX - THRESHOLD_MIN)) * 100;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-[220px] flex-1 space-y-2">
          <div className="flex items-baseline justify-between">
            <label htmlFor={`${id}-range`} className="text-[13px] font-medium">
              Minimum confidence for an automated verdict
            </label>
            <span className="text-xs text-muted-foreground">{thresholdLabel(value)}</span>
          </div>
          <input
            id={`${id}-range`}
            type="range"
            min={THRESHOLD_MIN * 100}
            max={THRESHOLD_MAX * 100}
            step={1}
            value={percent}
            disabled={disabled}
            onChange={(e) => onChange(Number(e.target.value) / 100)}
            aria-valuetext={`${percent}%, ${thresholdLabel(value)}`}
            className="threshold-range w-full"
            style={{ '--fill': `${fill}%` } as React.CSSProperties}
          />
          <div className="flex justify-between text-[11px] text-muted-foreground" aria-hidden="true">
            <span>10%</span>
            <span>99%</span>
          </div>
        </div>
        <div className="w-28 space-y-2">
          <label htmlFor={id} className="text-[13px] font-medium">
            Threshold
          </label>
          <div className="relative">
            <Input
              id={id}
              inputMode="numeric"
              value={text}
              disabled={disabled}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : `${id}-hint`}
              onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))}
              onBlur={(e) => commitText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitText((e.target as HTMLInputElement).value);
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = Math.min(Math.max(percent + (e.key === 'ArrowUp' ? 1 : -1), 10), 99);
                  onChange(next / 100);
                }
              }}
              className="tabular pr-7 text-right"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Threshold presets">
        {PRESETS.map((preset) => {
          const active = Math.abs(preset.value - value) < 0.001;
          return (
            <button
              key={preset.value}
              type="button"
              disabled={disabled}
              onClick={() => onChange(preset.value)}
              aria-pressed={active}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'border-primary/40 bg-primary/[0.06]' : 'hover:bg-muted/60',
              )}
            >
              <span className="block text-[13px] font-medium">
                {preset.label} <span className="tabular text-muted-foreground">{Math.round(preset.value * 100)}%</span>
              </span>
              <span className="block text-[11px] text-muted-foreground">{preset.hint}</span>
            </button>
          );
        })}
      </div>

      {/* Outcome band: what the threshold does to a verdict's confidence score */}
      <div aria-hidden="true" className="space-y-1.5">
        <div className="flex h-7 overflow-hidden rounded-md text-[11px] font-medium">
          <div className="flex items-center justify-center bg-warning-soft px-2 text-warning" style={{ width: `${value * 100}%` }}>
            <span className="truncate">{value >= 0.25 ? 'Human review' : ''}</span>
          </div>
          <div className="w-[2px] bg-card" />
          <div className="flex flex-1 items-center justify-center bg-success-soft px-2 text-success">
            <span className="truncate">{value <= 0.8 ? 'Automated verdict' : value <= 0.9 ? 'Automated' : ''}</span>
          </div>
        </div>
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>0% confidence</span>
          <span>100%</span>
        </div>
      </div>

      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : (
        <p id={`${id}-hint`} className="text-xs leading-5 text-muted-foreground">
          When the AI&rsquo;s confidence in a compliance verdict is below {percent}%, it abstains and the case goes
          to the oversight queue for a reviewer. Raising the threshold improves accuracy but increases review load.
        </p>
      )}
    </div>
  );
}
