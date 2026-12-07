import { RoleName } from '@synaprule/shared';
import type { NavigationMenuKey } from './api-client';

export interface NavItemDefinition {
  key: NavigationMenuKey;
  label: string;
  href: string;
  description: string;
}

export const NAV_ITEMS_BY_KEY: Record<NavigationMenuKey, NavItemDefinition> = {
  'agent-home': {
    key: 'agent-home',
    label: 'Agent Workspace',
    href: '/agent',
    description: 'Daily compliance checklist and coaching tasks',
  },
  'task-check': {
    key: 'task-check',
    label: 'Submit Task Check',
    href: '/coaching/submit',
    description: 'Pre-submission compliance check',
  },
  'ask-policy': {
    key: 'ask-policy',
    label: 'Ask the Policy',
    href: '/coaching/ask',
    description: 'Policy Q&A copilot with citations',
  },
  'policy-packs': {
    key: 'policy-packs',
    label: 'Policies',
    href: '/admin/policies',
    description: 'Upload and manage SOP documents',
  },
  'rules-studio': {
    key: 'rules-studio',
    label: 'Rules',
    href: '/admin/rules',
    description: 'JSON-Logic and NL rule authoring',
  },
  'users-roles': {
    key: 'users-roles',
    label: 'Admin Users',
    href: '/admin/users',
    description: 'Workspace members and role access',
  },
  'ai-governance': {
    key: 'ai-governance',
    label: 'Governance',
    href: '/admin/governance',
    description: 'Cost budgets, data sovereignty, thresholds',
  },
  'reviewer-queue': {
    key: 'reviewer-queue',
    label: 'Reviewer Queue',
    href: '/reviewer',
    description: 'Escalated flags and signed verdicts',
  },
  analytics: {
    key: 'analytics',
    label: 'Analytics & Risk',
    href: '/analytics',
    description: 'Adherence KPIs and clause violations',
  },
  'audit-console': {
    key: 'audit-console',
    label: 'Audit Ledger',
    href: '/audit',
    description: 'Tamper-evident hash chain verification',
  },
  tenants: {
    key: 'tenants',
    label: 'Tenants',
    href: '/super-admin/tenants',
    description: 'Provision and manage tenant workspaces',
  },
  'developer-portal': {
    key: 'developer-portal',
    label: 'Developer Overview',
    href: '/agent',
    description: 'API and integration configuration',
  },
};

export const ROLE_FALLBACK_MENUS: Record<RoleName, readonly NavigationMenuKey[]> = {
  [RoleName.PLATFORM_SUPER_ADMIN]: ['tenants', 'ai-governance'],
  [RoleName.TENANT_ADMIN]: ['policy-packs', 'rules-studio', 'users-roles', 'ai-governance'],
  [RoleName.COMPLIANCE_OFFICER]: ['reviewer-queue', 'policy-packs', 'analytics'],
  [RoleName.FRONTLINE_AGENT]: ['agent-home', 'task-check', 'ask-policy'],
  [RoleName.MANAGER]: ['analytics', 'users-roles'],
  [RoleName.AUDITOR]: ['audit-console'],
  [RoleName.INTEGRATION_DEVELOPER]: ['developer-portal'],
};

export const ROLE_LABELS: Record<RoleName, string> = {
  [RoleName.PLATFORM_SUPER_ADMIN]: 'Platform Super Admin',
  [RoleName.TENANT_ADMIN]: 'Tenant Admin',
  [RoleName.COMPLIANCE_OFFICER]: 'Compliance Officer',
  [RoleName.FRONTLINE_AGENT]: 'Frontline Agent',
  [RoleName.MANAGER]: 'Manager',
  [RoleName.AUDITOR]: 'Auditor',
  [RoleName.INTEGRATION_DEVELOPER]: 'Integration Developer',
};

export function resolveNavItemsForUser(
  role: RoleName,
  allowedMenus?: readonly NavigationMenuKey[],
): NavItemDefinition[] {
  const keys =
    allowedMenus && allowedMenus.length > 0 ? allowedMenus : (ROLE_FALLBACK_MENUS[role] ?? []);
  return keys
    .map((key) => NAV_ITEMS_BY_KEY[key])
    .filter((item): item is NavItemDefinition => Boolean(item));
}

/** Roles that land on the admin Overview dashboard instead of their first module. */
export const OVERVIEW_ROLES: ReadonlySet<RoleName> = new Set([
  RoleName.PLATFORM_SUPER_ADMIN,
  RoleName.TENANT_ADMIN,
]);

export const OVERVIEW_HREF = '/overview';
export const SETTINGS_HREF = '/settings';

export function getDefaultRouteForRole(
  role: RoleName,
  allowedMenus?: readonly NavigationMenuKey[],
): string {
  if (OVERVIEW_ROLES.has(role)) return OVERVIEW_HREF;
  const items = resolveNavItemsForUser(role, allowedMenus);
  return items[0]?.href ?? '/agent';
}

/** Canonical sidebar order for the admin console. Unlisted keys keep their API order after these. */
const SHELL_ORDER: readonly NavigationMenuKey[] = [
  'tenants',
  'users-roles',
  'policy-packs',
  'rules-studio',
  'ai-governance',
];

export type ShellNavKey = NavigationMenuKey | 'overview' | 'settings';

export interface ShellNavItem {
  key: ShellNavKey;
  label: string;
  href: string;
  description: string;
}

/**
 * Full sidebar model: Overview (admin roles), role-permitted modules in canonical order,
 * and Settings for every signed-in user. Role filtering still comes from `allowedMenus`.
 */
export function buildShellNav(
  role: RoleName,
  allowedMenus?: readonly NavigationMenuKey[],
): { primary: ShellNavItem[]; secondary: ShellNavItem[] } {
  const permitted = resolveNavItemsForUser(role, allowedMenus);
  // The platform admin directory runs on preview data until a cross-tenant users endpoint
  // exists (docs/ADMIN_CONSOLE.md, gap G-1). The API's menu list doesn't include it yet.
  if (role === RoleName.PLATFORM_SUPER_ADMIN && !permitted.some((item) => item.key === 'users-roles')) {
    const users = NAV_ITEMS_BY_KEY['users-roles'];
    if (users) permitted.push(users);
  }
  const rank = (key: NavigationMenuKey) => {
    const index = SHELL_ORDER.indexOf(key);
    return index === -1 ? SHELL_ORDER.length : index;
  };
  const ordered = permitted
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.key) - rank(b.item.key) || a.index - b.index)
    .map(({ item }) => item);

  const primary: ShellNavItem[] = [];
  if (OVERVIEW_ROLES.has(role)) {
    primary.push({
      key: 'overview',
      label: 'Overview',
      href: OVERVIEW_HREF,
      description: 'Workspace health at a glance',
    });
  }
  primary.push(...ordered);

  return {
    primary,
    secondary: [
      {
        key: 'settings',
        label: 'Settings',
        href: SETTINGS_HREF,
        description: 'Profile, security and workspace preferences',
      },
    ],
  };
}
