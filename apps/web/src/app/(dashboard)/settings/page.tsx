'use client';

import * as React from 'react';
import { Clock, KeyRound, Link2, LockKeyhole, LogOut, PanelLeftClose, Save, ShieldCheck, UserRound } from 'lucide-react';
import { Language, UpdateMyPreferencesRequestSchema, type UpdateMyPreferencesRequest } from '@synaprule/shared';
import { DataSourcePill, DetailList, PageHeader, Panel } from '@/components/admin/page';
import { Avatar } from '@/components/shell/dashboard-shell';
import { useSession } from '@/components/shell/session-context';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/primitives';
import { ThemeSegmented } from '@/components/shell/theme-switcher';
import { toast } from '@/components/ui/toaster';
import { describeApiError, getApiBaseUrl } from '@/lib/api-client';
import { usersApi } from '@/lib/api/endpoints';
import { LANGUAGE_OPTIONS, isLanguage, useLanguage, type MessageKey } from '@/lib/i18n';
import { ROLE_LABELS } from '@/lib/navigation';
import { readSidebarCollapsed, writeSidebarCollapsed } from '@/lib/preferences';

// Mirrors apps/api/src/modules/tenancy-identity (DEFAULT_SESSION_INACTIVITY_MINUTES,
// MAX_FAILED_LOGIN_ATTEMPTS, LOCKOUT_DURATION_MINUTES). Read-only: there is no settings API.
const SESSION_IDLE_MINUTES = 30;
const LOCKOUT_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export default function SettingsPage() {
  const { user, signOut, updateUser } = useSession();
  const { setLanguage: setUiLanguage, t } = useLanguage();
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const [fullName, setFullName] = React.useState(user.fullName);
  const [email, setEmail] = React.useState(user.email);
  const [language, setLanguage] = React.useState<Language>(user.language);
  const [fieldErrors, setFieldErrors] = React.useState<{ fullName?: string; email?: string }>({});
  const [savingProfile, setSavingProfile] = React.useState(false);

  React.useEffect(() => {
    setFullName(user.fullName);
    setEmail(user.email);
    setLanguage(user.language);
    setFieldErrors({});
  }, [user.fullName, user.email, user.language]);

  React.useEffect(() => setSidebarCollapsed(readSidebarCollapsed()), []);

  const dirty =
    fullName.trim() !== user.fullName ||
    email.trim().toLowerCase() !== user.email.toLowerCase() ||
    language !== user.language;

  function resetProfileForm() {
    setFullName(user.fullName);
    setEmail(user.email);
    setLanguage(user.language);
    setFieldErrors({});
  }

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (!dirty || savingProfile) return;

    const patch: UpdateMyPreferencesRequest = {};
    if (fullName.trim() !== user.fullName) patch.fullName = fullName.trim();
    if (email.trim().toLowerCase() !== user.email.toLowerCase()) patch.email = email.trim();
    if (language !== user.language) patch.language = language;

    const parsed = UpdateMyPreferencesRequestSchema.safeParse(patch);
    if (!parsed.success) {
      const nextErrors: { fullName?: string; email?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'fullName' && !nextErrors.fullName) nextErrors.fullName = issue.message;
        if (key === 'email' && !nextErrors.email) nextErrors.email = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSavingProfile(true);
    try {
      const res = await usersApi.updateMe(parsed.data);
      updateUser(res.user, res.allowedMenus);
      if (isLanguage(res.user.language)) {
        setUiLanguage(res.user.language);
      }
      toast.success(t('settings.updated'), {
        description: `${res.user.fullName} (${res.user.email})`,
      });
    } catch (err) {
      toast.error(t('settings.updateError'), { description: describeApiError(err) });
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title={t('settings.title')}
        meta={<DataSourcePill source="live" detail="GET /api/v1/auth/me · PATCH /api/v1/me" />}
        description={t('settings.desc')}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={<span className="flex items-center gap-2"><UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t('settings.profile')}</span>} bodyClassName="px-5 pb-5">
          <div className="mb-4 flex items-center gap-3">
            <Avatar name={fullName.trim() || user.fullName} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{fullName.trim() || user.fullName}</p>
              <p className="truncate text-[13px] text-muted-foreground" dir="ltr">{email.trim() || user.email}</p>
            </div>
          </div>

          <form noValidate onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
            <Field id="profile-full-name" label={t('settings.fullName')} required error={fieldErrors.fullName}>
              {(props) => (
                <Input
                  {...props}
                  value={fullName}
                  maxLength={120}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (fieldErrors.fullName) setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                  }}
                />
              )}
            </Field>

            <Field id="profile-email" label={t('settings.email')} required error={fieldErrors.email}>
              {(props) => (
                <Input
                  {...props}
                  dir="ltr"
                  type="email"
                  value={email}
                  maxLength={255}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                />
              )}
            </Field>

            <Field id="profile-language" label={t('settings.language')}>
              {(props) => (
                <Select
                  {...props}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as Language)}
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}{opt.native !== opt.label ? ` (${opt.native})` : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <DetailList
              items={[
                { label: t('settings.role'), value: t(`role.${user.role}` as MessageKey) || ROLE_LABELS[user.role] },
                { label: t('settings.workspace'), value: <code className="font-mono text-[13px]" dir="ltr">{user.tenantSlug}</code> },
              ]}
            />

            <p className="text-xs leading-5 text-muted-foreground">
              {t('settings.lockedHint')}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              <Button type="button" variant="outline" disabled={!dirty || savingProfile} onClick={resetProfileForm}>
                {t('settings.reset')}
              </Button>
              <Button type="submit" loading={savingProfile} disabled={!dirty || savingProfile}>
                <Save className="h-4 w-4" aria-hidden="true" />
                {t('settings.save')}
              </Button>
            </div>
          </form>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t('settings.security')}</span>} bodyClassName="px-5 pb-5">
          <ul className="space-y-3.5 text-[13px]">
            <SecurityFact icon={Clock} title={t('settings.idleTitle', { minutes: SESSION_IDLE_MINUTES })}>
              {t('settings.idleBody')}
            </SecurityFact>
            <SecurityFact icon={LockKeyhole} title={t('settings.lockoutTitle', { minutes: LOCKOUT_MINUTES, attempts: LOCKOUT_ATTEMPTS })}>
              {t('settings.lockoutBody')}
            </SecurityFact>
            <SecurityFact icon={KeyRound} title={t('settings.cookieTitle')}>
              {t('settings.cookieBody')}
            </SecurityFact>
          </ul>
          <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4">
            <p className="text-xs text-muted-foreground">{t('settings.signOutHint')}</p>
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
              {t('shell.signOut')}
            </Button>
          </div>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><PanelLeftClose className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t('settings.interface')}</span>} description={t('settings.interfaceDesc')} bodyClassName="px-5 pb-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
            <div>
              <p className="text-[13px] font-medium">{t('settings.appearance')}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.appearanceHint')}</p>
            </div>
            <ThemeSegmented />
          </div>
          <div className="mt-4 flex items-start justify-between gap-4">
            <div>
              <p id="pref-sidebar" className="text-[13px] font-medium">{t('settings.collapseSidebar')}</p>
              <p id="pref-sidebar-hint" className="mt-0.5 text-xs text-muted-foreground">
                {t('settings.collapseSidebarHint')}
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
              <p className="text-[13px] font-medium">{t('settings.searchCommands')}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.searchCommandsHint')}</p>
            </div>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground" dir="ltr">Ctrl K</kbd>
          </div>
        </Panel>

        <Panel title={<span className="flex items-center gap-2"><Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{t('settings.connection')}</span>} bodyClassName="px-5 pb-5">
          <DetailList
            items={[
              { label: t('settings.apiEndpoint'), value: <code className="break-all font-mono text-[13px]" dir="ltr">{getApiBaseUrl()}/api/v1</code> },
              { label: t('settings.authMethod'), value: t('settings.sessionCookie') },
            ]}
          />
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            Set with <code className="font-mono" dir="ltr">NEXT_PUBLIC_API_URL</code> when the console is built.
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
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}
