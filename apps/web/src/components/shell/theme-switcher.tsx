'use client';

import * as React from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Segmented } from '@/components/ui/primitives';
import { useOptionalLanguage, type MessageKey } from '@/lib/i18n';
import { useTheme, type ThemePreference } from '@/lib/theme';
import { cn } from '@/lib/utils';

const OPTIONS: ReadonlyArray<{ value: ThemePreference; key: MessageKey; fallback: string; icon: typeof Sun }> = [
  { value: 'light', key: 'theme.light', fallback: 'Light', icon: Sun },
  { value: 'dark', key: 'theme.dark', fallback: 'Dark', icon: Moon },
  { value: 'system', key: 'theme.system', fallback: 'System', icon: Monitor },
];

function useLabel() {
  const lang = useOptionalLanguage();
  return (key: MessageKey, fallback: string) => (lang ? lang.t(key) : fallback);
}

/** Header button: shows the current mode and opens Light / Dark / System. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const label = useLabel();
  const Icon = resolvedTheme === 'dark' ? Moon : Sun;
  const currentLabel = label(OPTIONS.find((o) => o.value === theme)!.key, theme);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${label('theme.label', 'Theme')}: ${currentLabel}`}
          className={cn(
            'relative flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
            className,
          )}
        >
          <Icon key={resolvedTheme} className="h-4 w-4 animate-pop-in" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel className="text-xs font-normal leading-4">
          {label('theme.menuHint', 'Applies to this browser.')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {OPTIONS.map((option) => {
          const OptionIcon = option.icon;
          const selected = option.value === theme;
          return (
            <DropdownMenuItem
              key={option.value}
              role="menuitemradio"
              aria-checked={selected}
              onSelect={() => setTheme(option.value)}
            >
              <OptionIcon aria-hidden="true" />
              <span className="flex-1">{label(option.key, option.fallback)}</span>
              {selected ? <Check className="!text-primary" aria-hidden="true" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Inline three-way control for the Settings page. */
export function ThemeSegmented({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const label = useLabel();
  return (
    <Segmented
      label={label('theme.label', 'Theme')}
      value={theme}
      onValueChange={setTheme}
      className={className}
      options={OPTIONS.map((option) => {
        const OptionIcon = option.icon;
        return {
          value: option.value,
          label: (
            <>
              <OptionIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {label(option.key, option.fallback)}
            </>
          ),
        };
      })}
    />
  );
}
