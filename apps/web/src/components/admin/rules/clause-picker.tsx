'use client';

import * as React from 'react';
import { BookOpenText, Check, ChevronsUpDown, X } from 'lucide-react';
import type { ClauseDto } from '@synaprule/shared';
import { SearchInput } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { policiesApi } from '@/lib/api/endpoints';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

export interface PackClause extends ClauseDto {
  documentTitle: string;
}

/** Loads every clause from the latest indexed version of each document in a pack. */
export function usePackClauses(policyPackId: string) {
  return useResource<PackClause[]>(
    policyPackId
      ? async () => {
          const docs = await policiesApi.listDocuments(policyPackId);
          const indexed = docs
            .map((d) => ({ doc: d, version: d.versions.find((v) => v.status === 'INDEXED' || v.status === 'PUBLISHED') }))
            .filter((x): x is { doc: typeof x.doc; version: NonNullable<typeof x.version> } => Boolean(x.version));
          const lists = await Promise.all(
            indexed.map(async ({ doc, version }) =>
              (await policiesApi.listClauses(version.id)).map((c) => ({ ...c, documentTitle: doc.title })),
            ),
          );
          return lists.flat();
        }
      : null,
    [policyPackId],
  );
}

export function ClausePicker({
  id,
  policyPackId,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  policyPackId: string;
  value: string[];
  onChange: (ids: string[]) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const clauses = usePackClauses(policyPackId);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const items = React.useMemo(() => clauses.data ?? [], [clauses.data]);
  const byId = React.useMemo(() => new Map(items.map((c) => [c.id, c])), [items]);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (c) =>
          c.body.toLowerCase().includes(q) ||
          (c.heading ?? '').toLowerCase().includes(q) ||
          (c.sectionNo ?? '').includes(q) ||
          c.documentTitle.toLowerCase().includes(q),
      )
    : items;
  const groups = Array.from(new Set(filtered.map((c) => c.documentTitle)));

  function toggle(clauseId: string) {
    onChange(value.includes(clauseId) ? value.filter((v) => v !== clauseId) : [...value, clauseId]);
  }

  const label = (c: PackClause | undefined, idValue: string) =>
    c ? `${c.sectionNo ? `§${c.sectionNo} ` : ''}${c.heading ?? c.body.slice(0, 40)}` : `${idValue.slice(0, 8)}…`;

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            disabled={!policyPackId}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(
              'flex h-9 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm shadow-panel transition-colors hover:border-muted-foreground/40 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60',
              invalid && 'border-danger',
            )}
          >
            <BookOpenText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className={cn('flex-1 truncate', value.length === 0 && 'text-muted-foreground')}>
              {!policyPackId
                ? 'Choose a policy pack first'
                : value.length === 0
                  ? 'Select the clauses this rule enforces'
                  : `${value.length} clause${value.length === 1 ? '' : 's'} cited`}
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(560px,calc(100vw-2rem))] p-0">
          <div className="border-b p-2.5">
            <SearchInput value={query} onChange={setQuery} label="Search clauses" placeholder="Search section, heading or text" />
          </div>
          <div className="max-h-[340px] overflow-y-auto p-1.5" role="listbox" aria-multiselectable="true" aria-label="Policy clauses">
            {clauses.initialLoading ? (
              <div className="space-y-2 p-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : clauses.error ? (
              <p className="px-3 py-6 text-center text-xs text-danger">{describeApiError(clauses.error)}</p>
            ) : items.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                This pack has no indexed clauses yet. Upload and process a document on the Policies page first.
              </p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">No clauses match “{query}”.</p>
            ) : (
              groups.map((title) => (
                <div key={title} role="group" aria-label={title} className="pb-1">
                  <p className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">{title}</p>
                  {filtered
                    .filter((c) => c.documentTitle === title)
                    .map((c) => {
                      const selected = value.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          role="option"
                          aria-selected={selected}
                          tabIndex={0}
                          onClick={() => toggle(c.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggle(c.id);
                            }
                          }}
                          className={cn(
                            'flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-[13px] outline-none hover:bg-accent focus-visible:bg-accent',
                            selected && 'bg-info-soft/70',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                              selected ? 'border-primary-solid bg-primary-solid text-white' : 'border-input bg-card',
                            )}
                            aria-hidden="true"
                          >
                            {selected ? <Check className="h-3 w-3" /> : null}
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-baseline gap-1.5">
                              {c.sectionNo ? <span className="font-mono text-xs font-medium text-primary">§{c.sectionNo}</span> : null}
                              <span className="font-medium">{c.heading ?? 'Untitled clause'}</span>
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs leading-4 text-muted-foreground">{c.body}</span>
                          </span>
                        </div>
                      );
                    })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center justify-between border-t px-3 py-2">
            <span className="text-xs text-muted-foreground">{value.length} selected</span>
            <Button size="sm" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Cited clauses">
          {value.map((cid) => (
            <li key={cid} className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/50 py-0.5 pl-2 pr-0.5 text-xs">
              <span className="truncate">{label(byId.get(cid), cid)}</span>
              <button
                type="button"
                onClick={() => toggle(cid)}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label={`Remove ${label(byId.get(cid), cid)}`}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
