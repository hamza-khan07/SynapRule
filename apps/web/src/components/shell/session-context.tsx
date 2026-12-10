'use client';

import * as React from 'react';
import { RoleName, type AuthUserDto } from '@synaprule/shared';
import type { NavigationMenuKey } from '@/lib/api-client';

export interface SessionValue {
  user: AuthUserDto;
  allowedMenus: NavigationMenuKey[];
  isSuperAdmin: boolean;
  isTenantAdmin: boolean;
  /** True when the user may author / mutate tenant content (packs, uploads, rules). */
  canAuthorRules: boolean;
  signOut: () => Promise<void>;
  updateUser: (user: AuthUserDto, allowedMenus?: NavigationMenuKey[]) => void;
}

const SessionContext = React.createContext<SessionValue | null>(null);

export function SessionProvider({ value, children }: { value: SessionValue; children: React.ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = React.useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <DashboardShell>');
  return value;
}

export function useOptionalSession(): SessionValue | null {
  return React.useContext(SessionContext);
}

export function deriveSessionFlags(user: AuthUserDto) {
  return {
    isSuperAdmin: user.role === RoleName.PLATFORM_SUPER_ADMIN,
    isTenantAdmin: user.role === RoleName.TENANT_ADMIN,
    canAuthorRules: user.role === RoleName.TENANT_ADMIN || user.role === RoleName.COMPLIANCE_OFFICER,
  };
}
