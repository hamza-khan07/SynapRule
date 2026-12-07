'use client';

import * as React from 'react';
import { Clock, KeyRound, Link2, LockKeyhole, LogOut, PanelLeftClose, ShieldCheck, UserRound } from 'lucide-react';
import { Language } from '@synaprule/shared';
import { DataSourcePill, DetailList, PageHeader, Panel } from '@/components/admin/page';
import { Avatar } from '@/components/shell/dashboard-shell';
import { useSession } from '@/components/shell/session-context';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/primitives';
import { getApiBaseUrl } from '@/lib/api-client';
import { ROLE_LABELS } from '@/lib/navigation';
import { readSidebarCollapsed, writeSidebarCollapsed } from '@/lib/preferences';

// Mirrors apps/api/src/modules/tenancy-identity (DEFAULT_SESSION_INACTIVITY_MINUTES,
// MAX_FAILED_LOGIN_ATTEMPTS, LOCKOUT_DURATION_MINUTES). Read-only: there is no settings API.
const SESSION_IDLE_MINUTES = 30;
const LOCKOUT_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

const LANGUAGE_LABELS: Record<string, string> = {
  [Language.EN]: 'English',
  [Language.UR]: 'Urdu',
  [Language.ROMAN_URDU]: 'Roman Urdu',
};

export default function SettingsPage() {
  const { user, signOut } = useSession();
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => setSidebarCollapsed(readSidebarCollapsed()), []);

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Settings"
        meta={<DataSourcePill source="live" detail="Your profile comes from the current session (GET /api/v1/auth/me)." />}
        description="Your account, how sessions are protected, and preferences for this browser."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={<span className="flex items-center gap-2"><UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Profile</span>} bodyClassName="px-5 pb-5">
          <div className="mb-4 flex items-center gap-3">
            <Avatar name={user.fullName} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{user.fullName}</p>
              <p className="truncate text-[13px] text-muted-foreground">{user.email}</p>
            </div>
          </div>
          <DetailList
            items={[
              { label: 'Role', value: ROLE_LABELS[user.role] },
              { label: 'Workspace', value: <code className="font-mono text-[13px]">{user.tenantSlug}</code> },
              { label: 'Language', value: LANGUAGE_LABELS[user.language] ?? user.language },
            ]}
          />
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            Your name, email and role are managed by your administrator.
          </p>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Security</span>} bodyClassName="px-5 pb-5">
          <ul className="space-y-3.5 text-[13px]">
            <SecurityFact icon={Clock} title={`Signed out after ${SESSION_IDLE_MINUTES} minutes of inactivity`}>
              Each request extends the session. Closing the browser does not sign you out.
            </SecurityFact>
            <SecurityFact icon={LockKeyhole} title={`Locked for ${LOCKOUT_MINUTES} minutes after ${LOCKOUT_ATTEMPTS} failed sign-ins`}>
              Protects against password guessing. An administrator can see locked accounts on the Admin Users page.
            </SecurityFact>
            <SecurityFact icon={KeyRound} title="Session cookie is HTTP-only">
              Scripts on the page can&rsquo;t read it, which limits the damage of a cross-site scripting bug.
            </SecurityFact>
          </ul>
          <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4">
            <p className="text-xs text-muted-foreground">End this session on this device.</p>
            <Button
              variant="outline"
              loading={signingOut}
              onClick={async () => {
                setSigningOut(true);
                try {
                  await signOut();
                } finally {
                  setSigningOut(false);
                }
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><PanelLeftClose className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Interface</span>} description="Saved in this browser only." bodyClassName="px-5 pb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p id="pref-sidebar" className="text-[13px] font-medium">Collapse the sidebar</p>
              <p id="pref-sidebar-hint" className="mt-0.5 text-xs text-muted-foreground">
                Show icons only, with names on hover. You can also toggle it from the sidebar.
              </p>
            </div>
            <Switch
              checked={sidebarCollapsed}
              aria-labelledby="pref-sidebar"
              aria-describedby="pref-sidebar-hint"
              onCheckedChange={(v) => {
                setSidebarCollapsed(v);
                writeSidebarCollapsed(v);
              }}
            />
          </div>
          <div className="mt-4 flex items-start justify-between gap-4 border-t pt-4">
            <div>
              <p className="text-[13px] font-medium">Search and commands</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Open the command palette from anywhere.</p>
            </div>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">Ctrl K</kbd>
          </div>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Connection</span>} bodyClassName="px-5 pb-5">
          <DetailList
            items={[
              { label: 'API endpoint', value: <code className="break-all font-mono text-[13px]">{getApiBaseUrl()}/api/v1</code> },
              { label: 'Authentication', value: 'Session cookie' },
            ]}
          />
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            Set with <code className="font-mono">NEXT_PUBLIC_API_URL</code> when the console is built.
          </p>
        </Panel>
      </div>
    </section>
  );
}

function SecurityFact({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}
