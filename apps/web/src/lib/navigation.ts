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
    label: 'Policy Packs',
    href: '/admin/policies',
    description: 'Upload and manage SOP documents',
  },
  'rules-studio': {
    key: 'rules-studio',
    label: 'Rule Studio',
    href: '/admin/rules',
    description: 'JSON-Logic and NL rule authoring',
  },
  'users-roles': {
    key: 'users-roles',
    label: 'Users & Roles',
    href: '/admin/users',
    description: 'Workspace members and role access',
  },
  'ai-governance': {
    key: 'ai-governance',
    label: 'AI Governance',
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

export function getDefaultRouteForRole(
  role: RoleName,
  allowedMenus?: readonly NavigationMenuKey[],
): string {
  const items = resolveNavItemsForUser(role, allowedMenus);
  return items[0]?.href ?? '/agent';
}
