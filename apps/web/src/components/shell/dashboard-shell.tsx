'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Bell,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
  Menu,
  Search,
  Settings,
  UserRound,
  X,
} from 'lucide-react';
import type { AuthUserDto, NotificationDto } from '@synaprule/shared';
import { Button } from '@/components/ui/button';
import { DialogOverlay } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/primitives';
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip';
import { ApiClientError, apiClient, type NavigationMenuKey } from '@/lib/api-client';
import { formatRelative, initials } from '@/lib/format';
import { ROLE_LABELS, buildShellNav, type ShellNavItem } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { CommandPalette, type CommandItem } from './command-palette';
import { LogoMark } from './logo';
import { SHELL_ICONS, buildBreadcrumbs } from './nav-config';
import { SessionProvider, deriveSessionFlags } from './session-context';

import { isLanguage, LanguageProvider, useLanguage, type MessageKey } from '@/lib/i18n';
import { LanguageSwitcher } from './language-switcher';
import { PREFERENCES_EVENT, readSidebarCollapsed, writeSidebarCollapsed } from '@/lib/preferences';
import type { RoleName } from '@synaprule/shared';

export interface DashboardShellProps {
  children: React.ReactNode;
}

function isCurrentPath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardShell({ children }: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = React.useState<AuthUserDto | null>(null);
  const [allowedMenus, setAllowedMenus] = React.useState<NavigationMenuKey[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setCollapsed(readSidebarCollapsed());
    sync();
    window.addEventListener(PREFERENCES_EVENT, sync);
    return () => window.removeEventListener(PREFERENCES_EVENT, sync);
  }, []);

  React.useEffect(() => {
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

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const signOut = React.useCallback(async () => {
    setSigningOut(true);
    try {
      await apiClient.auth.logout();
    } catch {
      // Clear local navigation regardless of network response
    } finally {
      router.replace('/login');
    }
  }, [router]);

  const updateUser = React.useCallback(
    (nextUser: AuthUserDto, nextMenus?: NavigationMenuKey[]) => {
      setUser(nextUser);
      if (nextMenus) {
        setAllowedMenus(nextMenus);
      }
    },
    [],
  );

  function toggleCollapsed() {
    writeSidebarCollapsed(!collapsed);
  }

  if (loading) return <ShellSkeleton />;

  if (loadError || !user) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <LogoMark />
        <div>
          <p className="text-sm font-semibold">Your workspace could not be loaded</p>
          <p className="mt-1 text-[13px] text-muted-foreground" role="alert">
            {loadError ?? 'Your session has expired.'}
          </p>
        </div>
        <Button onClick={() => router.replace('/login')}>Return to sign in</Button>
      </main>
    );
  }

  const flags = deriveSessionFlags(user);

  return (
    <SessionProvider value={{ user, allowedMenus, ...flags, signOut, updateUser }}>
      <LanguageProvider initial={isLanguage(user.language) ? user.language : 'en'}>
        <ShellFrame
          user={user}
          allowedMenus={allowedMenus}
          flags={flags}
          pathname={pathname}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          setMobileOpen={setMobileOpen}
          paletteOpen={paletteOpen}
          setPaletteOpen={setPaletteOpen}
          toggleCollapsed={toggleCollapsed}
          signOut={signOut}
          signingOut={signingOut}
        >
          {children}
        </ShellFrame>
      </LanguageProvider>
    </SessionProvider>
  );
}

function ShellFrame({
  user,
  allowedMenus,
  flags,
  pathname,
  collapsed,
  mobileOpen,
  setMobileOpen,
  paletteOpen,
  setPaletteOpen,
  toggleCollapsed,
  signOut,
  signingOut,
  children,
}: {
  user: AuthUserDto;
  allowedMenus: NavigationMenuKey[];
  flags: ReturnType<typeof deriveSessionFlags>;
  pathname: string;
  collapsed: boolean;
  mobileOpen: boolean;
  setMobileOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paletteOpen: boolean;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toggleCollapsed: () => void;
  signOut: () => Promise<void>;
  signingOut: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { t, htmlLang, dir } = useLanguage();

  const localizeNavItem = React.useCallback(
    (item: ShellNavItem): ShellNavItem => ({
      ...item,
      label: t(`nav.${item.key}` as MessageKey),
      description: t(`nav.${item.key}.desc` as MessageKey),
    }),
    [t],
  );

  const rawNav = buildShellNav(user.role, allowedMenus);
  const nav = {
    primary: rawNav.primary.map(localizeNavItem),
    secondary: rawNav.secondary.map(localizeNavItem),
  };
  const allNav = [...nav.primary, ...nav.secondary];
  const crumbs = buildBreadcrumbs(pathname, allNav, (segmentKey, fallback) => {
    const key = `segment.${segmentKey}` as MessageKey;
    const knownSegments = new Set(['admin', 'super-admin', 'new', 'coaching', 'details']);
    return knownSegments.has(segmentKey) ? t(key) : fallback;
  });
  const roleLabel = t(`role.${user.role as RoleName}` as MessageKey) || ROLE_LABELS[user.role] || user.role;

  const commandItems: CommandItem[] = [
    ...allNav.map((item) => ({
      id: `page-${item.key}`,
      label: item.label,
      hint: item.description,
      group: 'Pages' as const,
      href: item.href,
      icon: SHELL_ICONS[item.key],
    })),
    ...(allowedMenus.includes('tenants')
      ? [{ id: 'new-tenant', label: t('shell.action.addTenant'), group: 'Actions' as const, href: '/super-admin/tenants?create=1', icon: SHELL_ICONS.tenants }]
      : []),
    ...(allowedMenus.includes('users-roles')
      ? [{ id: 'new-user', label: t('shell.action.addUser'), group: 'Actions' as const, href: '/admin/users?create=1', icon: SHELL_ICONS['users-roles'] }]
      : []),
    ...(allowedMenus.includes('policy-packs') && flags.isTenantAdmin
      ? [{ id: 'upload', label: t('shell.action.uploadPolicy'), group: 'Actions' as const, href: '/admin/policies?upload=1', icon: SHELL_ICONS['policy-packs'] }]
      : []),
    ...(allowedMenus.includes('rules-studio') && flags.canAuthorRules
      ? [{ id: 'new-rule', label: t('shell.action.createRule'), group: 'Actions' as const, href: '/admin/rules/new', icon: SHELL_ICONS['rules-studio'] }]
      : []),
  ];

  const sidebar = (mobile: boolean) => (
    <SidebarContent
      user={user}
      roleLabel={roleLabel}
      primary={nav.primary}
      secondary={nav.secondary}
      pathname={pathname}
      collapsed={mobile ? false : collapsed}
      onToggleCollapsed={mobile ? undefined : toggleCollapsed}
      onSignOut={signOut}
      signingOut={signingOut}
    />
  );

  return (
      <TooltipProvider>
        <div
          lang={htmlLang}
          dir={dir}
          className="min-h-dvh bg-background"
          style={{ ['--sidebar-width' as string]: collapsed ? '68px' : '248px' }}
        >
          <a
            href="#dashboard-main"
            className="visually-hidden fixed start-3 top-3 z-[60] rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow"
          >
            {t('shell.skipToContent')}
          </a>

          {/* Desktop sidebar */}
          <aside
            className={cn(
              'fixed inset-y-0 start-0 z-30 hidden border-e bg-sidebar transition-[width] duration-200 ease-out lg:block',
              collapsed ? 'w-[68px]' : 'w-[248px]',
            )}
          >
            {sidebar(false)}
          </aside>

          {/* Mobile drawer */}
          <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <DialogPrimitive.Portal>
              <DialogOverlay className="lg:hidden" />
              <DialogPrimitive.Content
                lang={htmlLang}
                dir={dir}
                aria-describedby={undefined}
                className="fixed inset-y-0 start-0 z-50 w-[280px] max-w-[85vw] border-e bg-sidebar shadow-overlay focus:outline-none data-[state=open]:animate-slide-in-left lg:hidden"
              >
                <DialogPrimitive.Title className="visually-hidden">Navigation</DialogPrimitive.Title>
                <DialogPrimitive.Close
                  className="absolute end-3 top-3.5 rounded-md p-1.5 text-muted-foreground hover:bg-accent"
                  aria-label="Close navigation"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </DialogPrimitive.Close>
                {sidebar(true)}
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <div
            className={cn(
              'flex min-h-dvh flex-col transition-[padding] duration-200 ease-out',
              collapsed ? 'lg:ps-[68px]' : 'lg:ps-[248px]',
            )}
          >
            <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-background/75 sm:px-6">
              <Button
                variant="ghost"
                size="icon-sm"
                className="lg:hidden"
                aria-label="Open navigation"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
              </Button>

              <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
                <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
                  {crumbs.map((crumb, index) => {
                    const last = index === crumbs.length - 1;
                    return (
                      <li
                        key={`${crumb.label}-${index}`}
                        className={cn('flex min-w-0 items-center gap-1.5', index === 0 && 'hidden sm:flex')}
                      >
                        {index > 0 ? (
                          <ChevronRight
                            className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground/60 rtl:rotate-180', index === 1 && 'hidden sm:block')}
                            aria-hidden="true"
                          />
                        ) : null}
                        {last ? (
                          <span aria-current="page" className="truncate font-semibold text-foreground">
                            {crumb.label}
                          </span>
                        ) : crumb.href ? (
                          <Link href={crumb.href} className="truncate text-muted-foreground hover:text-foreground">
                            {crumb.label}
                          </Link>
                        ) : (
                          <span className="truncate text-muted-foreground">{crumb.label}</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </nav>

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="hidden h-8 w-[260px] items-center gap-2 rounded-md border bg-card px-2.5 text-[13px] text-muted-foreground shadow-panel transition-colors hover:border-[hsl(220_14%_80%)] hover:text-foreground md:flex"
                aria-label={t('shell.searchPlaceholder')}
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="flex-1 text-start">{t('shell.search')}</span>
                <kbd className="rounded border bg-muted px-1.5 font-sans text-[11px] leading-[18px]" dir="ltr">Ctrl K</kbd>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="md:hidden"
                aria-label={t('shell.searchPlaceholder')}
                onClick={() => setPaletteOpen(true)}
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </Button>

              <LanguageSwitcher />
              <NotificationsButton />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Account menu for ${user.fullName}`}
                    className="flex h-8 items-center gap-2 rounded-full ps-0.5 pe-0.5 transition-colors hover:bg-accent sm:pe-2"
                  >
                    <Avatar name={user.fullName} />
                    <span className="hidden max-w-[140px] truncate text-[13px] font-medium sm:block">
                      {user.fullName.split(' ')[0]}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-60">
                  <DropdownMenuLabel className="flex items-center gap-2.5">
                    <Avatar name={user.fullName} size="lg" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-foreground">{user.fullName}</span>
                      <span className="block truncate text-xs" dir="ltr">{user.email}</span>
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => router.push('/settings')}>
                    <UserRound aria-hidden="true" /> {t('shell.profile')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push('/settings')}>
                    <Settings aria-hidden="true" /> {t('shell.settings')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem tone="danger" disabled={signingOut} onSelect={() => void signOut()}>
                    <LogOut aria-hidden="true" /> {signingOut ? t('shell.signingOut') : t('shell.signOut')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </header>

            <main
              id="dashboard-main"
              tabIndex={-1}
              className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8"
            >
              {children}
            </main>
          </div>

          <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={commandItems} />
        </div>
      </TooltipProvider>
  );
}

/* ------------------------------------------------------------------------- */

function SidebarContent({
  user,
  roleLabel,
  primary,
  secondary,
  pathname,
  collapsed,
  onToggleCollapsed,
  onSignOut,
  signingOut,
}: {
  user: AuthUserDto;
  roleLabel: string;
  primary: ShellNavItem[];
  secondary: ShellNavItem[];
  pathname: string;
  collapsed: boolean;
  onToggleCollapsed?: () => void;
  onSignOut: () => Promise<void>;
  signingOut: boolean;
}) {
  const { t } = useLanguage();
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-14 items-center gap-2.5 border-b px-4', collapsed && 'justify-center px-0')}>
        <LogoMark />
        {collapsed ? null : (
          <div className="min-w-0 leading-tight">
            <p className="text-[15px] font-semibold tracking-[-0.01em]">SynapRule</p>
            <p className="truncate text-xs text-muted-foreground" dir="ltr">{user.tenantSlug}</p>
          </div>
        )}
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-0.5">
          {primary.map((item) => (
            <NavLink key={item.key} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
        </ul>
      </nav>

      <div className="space-y-0.5 px-3 pb-2">
        <ul className="space-y-0.5">
          {secondary.map((item) => (
            <NavLink key={item.key} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
        </ul>
        {onToggleCollapsed ? (
          <Tooltip content={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')} side="right" enabled={collapsed}>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
              aria-expanded={!collapsed}
              className={cn(
                'flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
                collapsed && 'justify-center px-0',
              )}
            >
              {collapsed ? (
                <ChevronsRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              ) : (
                <ChevronsLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              )}
              {collapsed ? null : t('shell.collapse')}
            </button>
          </Tooltip>
        ) : null}
      </div>

      <div className={cn('border-t p-3', collapsed && 'px-2')}>
        <div className={cn('flex items-center gap-2.5 rounded-lg p-1.5', collapsed && 'flex-col p-0')}>
          <Tooltip content={`${user.fullName} · ${roleLabel}`} side="right" enabled={collapsed}>
            <span tabIndex={collapsed ? 0 : -1}>
              <Avatar name={user.fullName} size="lg" />
            </span>
          </Tooltip>
          {collapsed ? null : (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-medium">{user.fullName}</p>
              <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
            </div>
          )}
          <Tooltip content={t('shell.signOut')} side={collapsed ? 'right' : 'top'}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('shell.signOut')}
              loading={signingOut}
              onClick={() => void onSignOut()}
            >
              {signingOut ? null : <LogOut className="h-4 w-4" aria-hidden="true" />}
            </Button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

function NavLink({ item, pathname, collapsed }: { item: ShellNavItem; pathname: string; collapsed: boolean }) {
  const Icon = SHELL_ICONS[item.key];
  const current = isCurrentPath(pathname, item.href);
  return (
    <li>
      <Tooltip content={item.label} side="right" enabled={collapsed}>
        <Link
          href={item.href}
          aria-current={current ? 'page' : undefined}
          aria-label={collapsed ? item.label : undefined}
          className={cn(
            'group relative flex h-9 items-center gap-3 rounded-md px-2.5 text-[13px] font-medium transition-colors',
            collapsed && 'justify-center px-0',
            current
              ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(15_27_45/0.06),0_0_0_1px_hsl(var(--border))]'
              : 'text-muted-foreground hover:bg-[hsl(220_18%_92%)] hover:text-foreground',
          )}
        >
          {current ? (
            <span
              aria-hidden="true"
              className="absolute -start-3 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-e-full bg-primary"
            />
          ) : null}
          <Icon
            className={cn('h-4 w-4 shrink-0', current ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')}
            aria-hidden="true"
          />
          {collapsed ? null : <span className="truncate">{item.label}</span>}
        </Link>
      </Tooltip>
    </li>
  );
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-[hsl(230_45%_92%)] font-semibold text-[hsl(230_50%_38%)]',
        size === 'md' ? 'h-7 w-7 text-[11px]' : 'h-8 w-8 text-xs',
      )}
    >
      {initials(name)}
    </span>
  );
}

function NotificationsButton() {
  const { t } = useLanguage();
  const [items, setItems] = React.useState<NotificationDto[]>([]);
  const [open, setOpen] = React.useState(false);

  const unreadCount = items.filter((item) => item.readAt === null).length;

  function markOne(id: string) {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? nowIso } : n)));
  }

  function markAll() {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: nowIso })));
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={t('shell.notifications')}>
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span
              className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-primary"
              aria-label={`${unreadCount} unread`}
            />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-[13px] font-semibold">
            {t('shell.notifications')}{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </p>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={markAll}
              className="text-xs font-medium text-primary hover:underline"
            >
              Mark all read
            </button>
          ) : null}
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-8 text-center">
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border bg-muted/50">
              <Bell className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </div>
            <p className="text-[13px] font-medium">{t('shell.notificationsDisabledTitle')}</p>
            <p className="mt-1 text-xs leading-4 text-muted-foreground">
              {t('shell.notificationsDisabledBody')}
            </p>
          </div>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => markOne(n.id)}
                  className={cn(
                    'flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-muted/40',
                    n.readAt === null && 'bg-primary/[0.04]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium">{n.title}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {formatRelative(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs leading-4 text-muted-foreground">{n.body}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-background" role="status" aria-label="Loading workspace">
      <aside className="fixed inset-y-0 left-0 hidden w-[248px] border-r bg-sidebar p-4 lg:block">
        <div className="flex items-center gap-2.5">
          <LogoMark />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="mt-8 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </div>
      </aside>
      <div className="lg:pl-[248px]">
        <div className="flex h-14 items-center border-b px-6">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="mx-auto max-w-[1320px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
