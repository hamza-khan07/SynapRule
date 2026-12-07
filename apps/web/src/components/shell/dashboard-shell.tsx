'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Building2,
  CheckCircle2,
  FileText,
  Home,
  LogOut,
  Menu,
  MessageSquareText,
  Scale,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { AuthUserDto } from '@synaprule/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiClientError, apiClient, type NavigationMenuKey } from '@/lib/api-client';
import { ROLE_LABELS, resolveNavItemsForUser } from '@/lib/navigation';
import { cn } from '@/lib/utils';

const NAV_ICONS: Record<NavigationMenuKey, React.ComponentType<{ className?: string }>> = {
  'agent-home': Home,
  'task-check': CheckCircle2,
  'ask-policy': MessageSquareText,
  'policy-packs': FileText,
  'rules-studio': Scale,
  'users-roles': Users,
  'ai-governance': SlidersHorizontal,
  'reviewer-queue': ShieldAlert,
  analytics: BarChart3,
  'audit-console': Activity,
  tenants: Building2,
  'developer-portal': SlidersHorizontal,
};

export interface DashboardShellProps {
  children: React.ReactNode;
}

export function DashboardShell({ children }: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const navId = useId();

  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [allowedMenus, setAllowedMenus] = useState<NavigationMenuKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.auth
      .me()
      .then((me) => {
        if (!active) return;
        setUser(me.user);
        setAllowedMenus(me.allowedMenus);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
          router.replace('/login');
          return;
        }
        setLoadError(err instanceof Error ? err.message : 'Unable to load workspace session.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await apiClient.auth.logout();
    } catch {
      // Clear local navigation regardless of network response
    } finally {
      router.replace('/login');
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-muted-foreground" role="status">
          <ShieldCheck className="h-5 w-5 animate-pulse text-primary" aria-hidden="true" />
          <span>Verifying session…</span>
        </div>
      </main>
    );
  }

  if (loadError || !user) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm text-destructive" role="alert">
          {loadError ?? 'Authentication session expired.'}
        </p>
        <Button onClick={() => router.replace('/login')}>Return to Sign in</Button>
      </main>
    );
  }

  const navItems = resolveNavItemsForUser(user.role, allowedMenus);
  const homeHref = navItems[0]?.href ?? '/agent';

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#dashboard-main"
        className="visually-hidden fixed left-3 top-3 z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="lg:hidden"
              aria-expanded={mobileMenuOpen}
              aria-controls={navId}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </Button>

            <Link
              href={homeHref}
              className="flex items-center gap-2.5 font-semibold tracking-tight"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>SynapRule</span>
            </Link>

            <Badge variant="outline" className="hidden sm:inline-flex">
              {user.tenantSlug}
            </Badge>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-none">{user.fullName}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {ROLE_LABELS[user.role] ?? user.role}
              </p>
            </div>
            <Badge className="hidden md:inline-flex" variant="secondary">
              {ROLE_LABELS[user.role] ?? user.role}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={signingOut}
              onClick={handleSignOut}
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        <aside
          className={cn(
            'border-b bg-card lg:min-h-[calc(100dvh-4rem)] lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r',
            mobileMenuOpen ? 'block' : 'hidden lg:block',
          )}
        >
          <nav id={navId} aria-label="Primary" className="p-4">
            <ul className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = NAV_ICONS[item.key];
                const isCurrent =
                  pathname === item.href ||
                  (item.href !== '/' && pathname.startsWith(`${item.href}/`));

                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      aria-current={isCurrent ? 'page' : undefined}
                      className={cn(
                        'flex min-h-11 items-center gap-3 rounded-md border-l-4 px-3 py-2 text-sm font-medium transition-colors',
                        isCurrent
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      {isCurrent ? (
                        <span className="text-[11px] font-semibold uppercase tracking-wide">
                          Active
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>

        <main id="dashboard-main" tabIndex={-1} className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
