'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { CornerDownLeft, Plus, Search, type LucideIcon } from 'lucide-react';
import { DialogOverlay } from '@/components/ui/dialog';
import { useOptionalLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  group: 'Pages' | 'Actions';
  href: string;
  icon: LucideIcon;
}

export function CommandPalette({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CommandItem[];
}) {
  const router = useRouter();
  const lang = useOptionalLanguage();
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listId = React.useId();

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) => item.label.toLowerCase().includes(q) || item.hint?.toLowerCase().includes(q),
    );
  }, [items, query]);

  React.useEffect(() => {
    setActive((prev) => Math.min(prev, Math.max(filtered.length - 1, 0)));
  }, [filtered.length]);

  function go(item: CommandItem | undefined) {
    if (!item) return;
    onOpenChange(false);
    router.push(item.href);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(filtered[active]);
    }
  }

  const groups: Array<CommandItem['group']> = ['Pages', 'Actions'];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[14vh] z-50 w-[calc(100vw-2rem)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-2xl border bg-popover shadow-overlay focus:outline-none data-[state=open]:animate-pop-in"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="visually-hidden">Search SynapRule</DialogPrimitive.Title>
          <div className="flex items-center gap-2.5 border-b px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
              aria-label={lang ? lang.t('shell.searchPlaceholder') : 'Search pages and actions'}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={lang ? lang.t('shell.searchPlaceholder') : 'Search pages and actions…'}
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground focus-visible:outline-none"
            />
            <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground sm:inline">
              Esc
            </kbd>
          </div>
          <div id={listId} role="listbox" aria-label="Results" className="scroll-thin max-h-[340px] overflow-y-auto p-1.5">
            {filtered.length === 0 ? (
              <p className="px-3 py-8 text-center text-[13px] text-muted-foreground">
                {lang ? lang.t('shell.noMatches', { query }) : `No pages or actions match “${query}”.`}
              </p>
            ) : (
              groups.map((group) => {
                const groupItems = filtered.filter((item) => item.group === group);
                if (groupItems.length === 0) return null;
                const groupLabel = lang ? lang.t(group === 'Pages' ? 'shell.pages' : 'shell.actions') : group;
                return (
                  <div key={group} role="group" aria-label={groupLabel} className="py-1">
                    <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">{groupLabel}</p>
                    {groupItems.map((item) => {
                      const index = filtered.indexOf(item);
                      const selected = index === active;
                      const Icon = item.group === 'Actions' ? Plus : item.icon;
                      return (
                        <div
                          key={item.id}
                          id={`${listId}-${item.id}`}
                          role="option"
                          aria-selected={selected}
                          onMouseMove={() => setActive(index)}
                          onClick={() => go(item)}
                          className={cn(
                            'flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-[13px]',
                            selected ? 'bg-accent' : '',
                          )}
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-md border bg-card">
                            <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          </span>
                          <span className="flex-1">
                            <span className="font-medium">{item.label}</span>
                            {item.hint ? (
                              <span className="ms-2 text-muted-foreground">{item.hint}</span>
                            ) : null}
                          </span>
                          {selected ? (
                            <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
