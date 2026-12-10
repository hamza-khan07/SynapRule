'use client';

import { Check, Languages } from 'lucide-react';
import { Language } from '@synaprule/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { usersApi } from '@/lib/api/endpoints';
import { LANGUAGE_OPTIONS, useLanguage } from '@/lib/i18n';
import { useOptionalSession } from './session-context';

/** EN / UR / Roman-Urdu switcher for app UI and AI responses (`FR-C.4`, `FR-5.4`). */
export function LanguageSwitcher({ persistToApi = true }: { persistToApi?: boolean } = {}) {
  const { language, setLanguage, t } = useLanguage();
  const session = useOptionalSession();
  const current = LANGUAGE_OPTIONS.find((o) => o.value === language) ?? LANGUAGE_OPTIONS[0]!;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Language: ${current.label}. Change language`}
          className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Languages className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline" lang={current.value === 'ur' ? 'ur' : undefined}>
            {current.short}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuLabel className="text-xs font-normal leading-4">
          {t('shell.langMenuHint')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {LANGUAGE_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onSelect={() => {
              setLanguage(option.value);
              if (session) {
                session.updateUser({ ...session.user, language: option.value as Language });
              }
              if (persistToApi) {
                void usersApi.updateLanguage(option.value as Language).catch(() => undefined);
              }
            }}
            aria-checked={option.value === language}
            role="menuitemradio"
          >
            <span className="flex-1">
              {option.label}
              {option.native !== option.label ? (
                <span className="ms-2 text-muted-foreground" lang="ur">
                  {option.native}
                </span>
              ) : null}
            </span>
            {option.value === language ? <Check className="h-4 w-4 text-primary" aria-hidden="true" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
