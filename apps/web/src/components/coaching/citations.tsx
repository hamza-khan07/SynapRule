'use client';

import * as React from 'react';
import { BookOpenText, ChevronDown } from 'lucide-react';
import type { CitationDto } from '@synaprule/shared';
import { useLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** Clause citations behind a flag or an answer (FR-4.6). Excerpts expand in place. */
export function CitationList({ citations, compact }: { citations: CitationDto[]; compact?: boolean }) {
  const { t } = useLanguage();
  if (citations.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <BookOpenText className="h-3.5 w-3.5" aria-hidden="true" />
        {t('common.sources')}
      </p>
      <ul className="space-y-1.5">
        {citations.map((c, i) => (
          <CitationItem key={`${c.clauseId}-${i}`} citation={c} index={i + 1} defaultOpen={!compact && i === 0} />
        ))}
      </ul>
    </div>
  );
}

function CitationItem({ citation, index, defaultOpen }: { citation: CitationDto; index: number; defaultOpen: boolean }) {
  const { t } = useLanguage();
  const [open, setOpen] = React.useState(defaultOpen);
  const id = React.useId();
  return (
    <li className="overflow-hidden rounded-lg border bg-card">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
      >
        <span className="tabular flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/10 text-[11px] font-semibold text-primary">
          {index}
        </span>
        <span className="min-w-0 flex-1" dir="ltr">
          <span className="block truncate text-[13px] font-medium">{citation.documentTitle}</span>
          <span className="block text-[11px] text-muted-foreground">
            {citation.sectionNo ? `${t('common.section')} ${citation.sectionNo} · ` : ''}
            <span className="tabular">{Math.round(citation.similarityScore * 100)}%</span> {t('common.match')}
          </span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open ? (
        <blockquote id={id} dir="auto" className="border-t bg-muted/25 px-3 py-2.5 text-[13px] leading-6 text-foreground/85">
          {citation.excerpt}
        </blockquote>
      ) : null}
    </li>
  );
}

/** Confidence as a short meter plus percentage. */
export function ConfidenceMeter({ value, threshold }: { value: number; threshold?: number }) {
  const { t } = useLanguage();
  const pct = Math.round(value * 100);
  const low = threshold !== undefined && value < threshold;
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
      {t('common.confidence')}
      <span
        role="meter"
        aria-label={t('common.confidence')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="relative h-1.5 w-14 overflow-hidden rounded-full bg-[hsl(220_16%_90%)]"
        dir="ltr"
      >
        <span className={cn('absolute inset-y-0 left-0 rounded-full', low ? 'bg-warning' : 'bg-primary')} style={{ width: `${pct}%` }} />
      </span>
      <span className="tabular font-medium text-foreground">{pct}%</span>
    </span>
  );
}
