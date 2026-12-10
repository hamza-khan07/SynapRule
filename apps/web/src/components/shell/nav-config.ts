import {
  Activity,
  BarChart3,
  Building2,
  CheckCircle2,
  Code2,
  FileStack,
  Gauge,
  Home,
  LayoutDashboard,
  MessageSquareText,
  Settings,
  ShieldAlert,
  UsersRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { NAV_ITEMS_BY_KEY, OVERVIEW_HREF, SETTINGS_HREF, type ShellNavKey } from '@/lib/navigation';

export const SHELL_ICONS: Record<ShellNavKey, LucideIcon> = {
  overview: LayoutDashboard,
  tenants: Building2,
  'users-roles': UsersRound,
  'policy-packs': FileStack,
  'rules-studio': Workflow,
  'ai-governance': Gauge,
  settings: Settings,
  'agent-home': Home,
  'task-check': CheckCircle2,
  'ask-policy': MessageSquareText,
  'reviewer-queue': ShieldAlert,
  analytics: BarChart3,
  'audit-console': Activity,
  'developer-portal': Code2,
};

/**
 * Module identity hue (HSL hue degrees), kept inside the indigo–violet–blue family so modules
 * are distinguishable without competing with status colours.
 */
export const MODULE_HUES: Record<ShellNavKey, number> = {
  overview: 243,
  tenants: 217,
  'users-roles': 262,
  'policy-packs': 232,
  'rules-studio': 278,
  'ai-governance': 199,
  settings: 228,
  'agent-home': 243,
  'task-check': 208,
  'ask-policy': 266,
  'reviewer-queue': 290,
  analytics: 212,
  'audit-console': 252,
  'developer-portal': 222,
};

/** Finds the module (nav key) that owns a pathname, using the longest matching href. */
export function moduleForPath(pathname: string): ShellNavKey | null {
  const entries: Array<{ key: string; href: string }> = [
    ...(Object.values(NAV_ITEMS_BY_KEY) as Array<{ key: string; href: string }>),
    { key: 'overview', href: OVERVIEW_HREF },
    { key: 'settings', href: SETTINGS_HREF },
  ];
  const match = entries
    .filter((item) => item.key in SHELL_ICONS)
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  return (match?.key as ShellNavKey | undefined) ?? null;
}

/** Breadcrumb labels for path segments that are not top-level nav items. */
export const SEGMENT_LABELS: Record<string, string> = {
  admin: 'Admin',
  'super-admin': 'Platform',
  new: 'New rule',
  coaching: 'Coaching',
};

export interface Crumb {
  label: string;
  href?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Builds a breadcrumb trail from the pathname, using nav item labels where a prefix matches.
 */
export function buildBreadcrumbs(
  pathname: string,
  navItems: ReadonlyArray<{ href: string; label: string }>,
  translateSegment?: (key: string, fallback: string) => string,
): Crumb[] {
  const seg = (key: string, fallback: string) => (translateSegment ? translateSegment(key, fallback) : fallback);
  const crumbs: Crumb[] = [{ label: 'SynapRule' }];
  const match = [...navItems]
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));

  if (!match) {
    const last = pathname.split('/').filter(Boolean).pop();
    if (last) {
      const fallback = SEGMENT_LABELS[last] ?? last.replace(/-/g, ' ');
      crumbs.push({ label: seg(last, fallback) });
    }
    return crumbs;
  }

  crumbs.push({ label: match.label, href: match.href });
  const rest = pathname.slice(match.href.length).split('/').filter(Boolean);
  for (const segment of rest) {
    if (UUID_RE.test(segment)) {
      crumbs.push({ label: seg('details', 'Details') });
    } else {
      crumbs.push({ label: seg(segment, SEGMENT_LABELS[segment] ?? segment) });
    }
  }
  return crumbs;
}
