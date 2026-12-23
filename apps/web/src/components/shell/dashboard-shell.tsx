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
import type { AuthUserDto } from '@synaprule/shared';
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
import { toast } from '@/components/ui/toaster';
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip';
import { ApiClientError, apiClient, describeApiError, type NavigationMenuKey } from '@/lib/api-client';
import { notificationsApi } from '@/lib/api/endpoints';
import { formatRelative, initials } from '@/lib/format';
import { ROLE_LABELS, buildShellNav, type ShellNavItem } from '@/lib/navigation';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';
import { CommandPalette, type CommandItem } from './command-palette';
import { BrandLockup, LogoMark } from './logo';
import { ThemeSwitcher } from './theme-switcher';
import { MODULE_HUES, SHELL_ICONS, buildBreadcrumbs } from './nav-config';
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
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-sidebar p-6 text-center">
        <LogoMark size="lg" />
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
        className="min-h-dvh bg-sidebar"
        style={{ ['--sidebar-width' as string]: collapsed ? '68px' : '252px' }}
      >
        <a
          href="#dashboard-main"
          className="visually-hidden fixed start-3 top-3 z-[60] rounded-md bg-primary-solid px-4 py-2 text-sm font-medium text-primary-foreground shadow"
        >
          {t('shell.skipToContent')}
        </a>

        {/* Desktop sidebar: sits on the window frame; the content floats beside it as one sheet. */}
        <aside
          className={cn(
            'fixed inset-y-0 start-0 z-30 hidden bg-sidebar transition-[width] duration-200 ease-out lg:block',
            collapsed ? 'w-[68px]' : 'w-[252px]',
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
              className="fixed inset-y-0 start-0 z-50 w-[284px] max-w-[85vw] border-e bg-sidebar shadow-overlay focus:outline-none data-[state=open]:animate-slide-in-left lg:hidden"
            >
              <DialogPrimitive.Title className="visually-hidden">Navigation</DialogPrimitive.Title>
              <DialogPrimitive.Close
                className="absolute end-3 top-4 rounded-md p-1.5 text-muted-foreground hover:bg-sidebar-hover hover:text-foreground"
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
            'transition-[padding] duration-200 ease-out lg:h-dvh lg:py-2 lg:pe-2',
            collapsed ? 'lg:ps-[68px]' : 'lg:ps-[252px]',
          )}
        >
          <div
            id="app-sheet"
            className="scroll-thin flex min-h-dvh flex-col bg-background lg:h-full lg:min-h-0 lg:overflow-y-auto lg:rounded-[14px] lg:border lg:shadow-panel"
          >
            <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 sm:px-6">
              <Button
                variant="ghost"
                size="icon-sm"
                className="lg:hidden"
                aria-label="Open navigation"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
              </Button>
              <span className="lg:hidden">
                <LogoMark size="sm" />
              </span>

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
                            className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground/50 rtl:rotate-180', index === 1 && 'hidden sm:block')}
                            aria-hidden="true"
                          />
                        ) : null}
                        {last ? (
                          <span aria-current="page" className="truncate font-medium text-foreground">
                            {crumb.label}
                          </span>
                        ) : crumb.href ? (
                          <Link href={crumb.href} className="truncate text-muted-foreground transition-colors hover:text-foreground">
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
                className="group me-1 hidden h-8 w-[240px] items-center gap-2 rounded-lg border bg-card px-2.5 text-[13px] text-muted-foreground shadow-panel transition-[border-color,color,box-shadow] hover:border-input hover:text-foreground md:flex"
                aria-label={t('shell.searchPlaceholder')}
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="flex-1 text-start">{t('shell.search')}</span>
                <kbd className="rounded-[5px] border bg-muted px-1.5 font-sans text-[11px] leading-[18px] text-muted-foreground" dir="ltr">Ctrl K</kbd>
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

              <ThemeSwitcher />
              <LanguageSwitcher />
              <NotificationsButton />

              <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-border sm:block" />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Account menu for ${user.fullName}`}
                    className="flex h-8 items-center gap-2 rounded-full p-0.5 transition-colors hover:bg-accent sm:pe-2.5"
                  >
                    <Avatar name={user.fullName} />
                    <span className="hidden max-w-[140px] truncate text-[13px] font-medium sm:block">
                      {user.fullName.split(' ')[0]}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-64">
                  <DropdownMenuLabel className="flex items-center gap-2.5">
                    <Avatar name={user.fullName} size="lg" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-foreground">{user.fullName}</span>
                      <span className="block truncate text-xs" dir="ltr">{user.email}</span>
                    </span>
                  </DropdownMenuLabel>
                  <div className="px-2.5 pb-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                      {roleLabel}
                    </span>
                  </div>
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
              className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-10 lg:py-8"
            >
              {children}
            </main>
          </div>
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
      <div className={cn('flex h-16 items-center px-4', collapsed && 'justify-center px-0')}>
        {collapsed ? (
          <LogoMark />
        ) : (
          <BrandLockup
            sub={
              <span className="inline-flex items-center gap-1.5" dir="ltr">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                {user.tenantSlug}
              </span>
            }
          />
        )}
      </div>

      <nav aria-label="Primary" className="scroll-thin flex-1 overflow-y-auto px-3 pb-4 pt-2">
        <ul className="space-y-[3px]">
          {primary.map((item) => (
            <NavLink key={item.key} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
        </ul>
      </nav>

      <div className="px-3 pb-2">
        <ul className="space-y-[3px]">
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
                'mt-[3px] flex h-8 w-full items-center gap-3 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-hover hover:text-foreground',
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

      <div className={cn('p-3 pt-1', collapsed && 'px-2')}>
        <div
          className={cn(
            'flex items-center gap-2.5 rounded-xl border border-transparent p-2 transition-colors hover:border-border hover:bg-sidebar-active',
            collapsed && 'flex-col p-0 hover:border-transparent hover:bg-transparent',
          )}
        >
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
          style={{ ['--tile-h' as string]: MODULE_HUES[item.key] }}
          className={cn(
            'group relative flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150',
            collapsed && 'justify-center px-0',
            current
              ? 'bg-sidebar-active text-foreground shadow-[0_1px_2px_rgb(16_19_43/0.06),0_0_0_1px_hsl(var(--border))]'
              : 'text-muted-foreground hover:bg-sidebar-hover hover:text-foreground',
          )}
        >
          <span
            className={cn(
              'flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors',
              current ? 'module-tile' : 'text-muted-foreground group-hover:text-foreground',
            )}
          >
            <Icon className="h-[15px] w-[15px]" aria-hidden="true" />
          </span>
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
        'bg-brand-gradient flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]',
        size === 'md' ? 'h-7 w-7 text-[11px]' : 'h-8 w-8 text-xs',
      )}
    >
      {initials(name)}
    </span>
  );
}

const NOTIFICATIONS_REFRESH_MS = 60_000;

/** Notification centre (FR-C.6): GET /api/v1/notifications, refreshed every minute and on open. */
function NotificationsButton() {
  const { t } = useLanguage();
  const [open, setOpen] = React.useState(false);
  const feed = useResource(() => notificationsApi.list(), []);
  const { reload } = feed;
  const items = feed.data?.items ?? [];
  const unreadCount = feed.data?.unreadCount ?? 0;

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, NOTIFICATIONS_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  async function markRead(request: () => Promise<unknown>) {
    try {
      await request();
      await reload();
    } catch (err) {
      toast.error(describeApiError(err));
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) void reload();
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={t('shell.notifications')}>
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span
              className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-background"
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
              onClick={() => void markRead(() => notificationsApi.markAllRead())}
              className="text-xs font-medium text-primary hover:underline"
            >
              {t('shell.markAllRead')}
            </button>
          ) : null}
        </div>
        {feed.initialLoading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : feed.error && !feed.data ? (
          <p role="alert" className="px-6 py-8 text-center text-xs text-muted-foreground">
            {describeApiError(feed.error)}
          </p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-8 text-center">
            <div className="module-tile mb-3 flex h-10 w-10 items-center justify-center rounded-xl">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </div>
            <p className="text-[13px] font-medium">{t('shell.notificationsEmptyTitle')}</p>
            <p className="mt-1 text-xs leading-4 text-muted-foreground">
              {t('shell.notificationsEmptyBody')}
            </p>
          </div>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (n.readAt === null) void markRead(() => notificationsApi.markRead(n.id));
                  }}
                  className={cn(
                    'flex w-full flex-col gap-0.5 px-4 py-3 text-start transition-colors hover:bg-muted/40',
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
    <div className="min-h-dvh bg-sidebar" role="status" aria-label="Loading workspace">
      <aside className="fixed inset-y-0 start-0 hidden w-[252px] p-4 lg:block">
        <div className="flex items-center gap-2.5">
          <LogoMark />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="mt-8 space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-full rounded-lg" />
          ))}
        </div>
      </aside>
      <div className="lg:h-dvh lg:py-2 lg:pe-2 lg:ps-[252px]">
        <div className="min-h-dvh bg-background lg:h-full lg:min-h-0 lg:rounded-[14px] lg:border">
          <div className="flex h-14 items-center border-b px-6">
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="mx-auto max-w-[1320px] space-y-6 px-4 py-8 sm:px-6 lg:px-10">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
