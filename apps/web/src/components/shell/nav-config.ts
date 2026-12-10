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
import type { ShellNavKey } from '@/lib/navigation';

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
