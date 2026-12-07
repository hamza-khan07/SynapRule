'use client';

import * as React from 'react';
import { getReferencedFields } from '@synaprule/shared';
import { rulesApi } from '@/lib/api/endpoints';
import { useResource } from '@/lib/use-resource';

/** Field paths already used by the tenant's rules, offered as autocomplete in the builder. */
export function useFieldSuggestions(): string[] {
  const rules = useResource(() => rulesApi.list(), []);
  return React.useMemo(() => {
    const fields = new Set<string>();
    for (const rule of rules.data ?? []) {
      for (const version of [rule.latestVersion, rule.activeVersion]) {
        if (!version) continue;
        try {
          getReferencedFields(version.logic).forEach((f) => fields.add(f));
        } catch {
          // ignore malformed historic logic
        }
      }
    }
    return Array.from(fields).sort();
  }, [rules.data]);
}
