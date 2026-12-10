'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, BookOpenCheck, Eye, EyeOff, Languages, LockKeyhole, ShieldCheck, Workflow } from 'lucide-react';
import { Language, LoginRequestSchema } from '@synaprule/shared';
import { LanguageSwitcher } from '@/components/shell/language-switcher';
import { BrandLockup, SynapseField } from '@/components/shell/logo';
import { ThemeSwitcher } from '@/components/shell/theme-switcher';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { LanguageProvider, useLanguage } from '@/lib/i18n';
import { getDefaultRouteForRole } from '@/lib/navigation';

interface LoginErrorState {
  kind: 'locked' | 'invalid' | 'disabled' | 'generic';
  title: string;
  message: string;
}

function mapLoginError(error: unknown): LoginErrorState {
  if (error instanceof ApiClientError) {
    if (error.status === 423 || error.code === 'ACCOUNT_LOCKED') {
      return {
        kind: 'locked',
        title: 'Account Temporarily Locked',
        message:
          error.message ||
          'Too many failed sign-in attempts. Your account is locked for 15 minutes before you can try again.',
      };
    }
    if (error.code === 'ACCOUNT_DISABLED') {
      return {
        kind: 'disabled',
        title: 'Account Unavailable',
        message: 'This user account or tenant workspace is currently suspended or inactive.',
      };
    }
    if (error.status === 401 || error.code === 'INVALID_CREDENTIALS') {
      return {
        kind: 'invalid',
        title: 'Invalid Credentials',
        message:
          'Email or password did not match our records. Accounts lock after 5 consecutive failures.',
      };
    }
    return {
      kind: 'generic',
      title: 'Sign-in Error',
      message: error.message,
    };
  }

  return {
    kind: 'generic',
    title: 'Connection Error',
    message: 'Unable to reach the authentication service. Check that the API server is running.',
  };
}

export default function LoginPage() {
  return (
    <LanguageProvider initial={Language.EN}>
      <LoginFormView />
    </LanguageProvider>
  );
}

function LoginFormView() {
  const router = useRouter();
  const { t, htmlLang, dir } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<LoginErrorState | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  function clearErrorsOnEdit() {
    if (errorState) {
      setErrorState(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorState(null);

    const parsed = LoginRequestSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      const emailIssue = parsed.error.issues.find((i) => i.path[0] === 'email');
      setErrorState({
        kind: 'generic',
        title: t('login.invalidEmail'),
        message: emailIssue?.message ?? t('login.invalidEmail'),
      });
      requestAnimationFrame(() => {
        alertRef.current?.focus();
      });
      return;
    }

    setSubmitting(true);

    try {
      const result = await apiClient.auth.login(parsed.data);
      let targetRoute = getDefaultRouteForRole(result.user.role);
      try {
        const me = await apiClient.auth.me();
        targetRoute = getDefaultRouteForRole(me.user.role, me.allowedMenus);
      } catch {
        // Fallback to role-derived route if /me is transiently unavailable
      }
      router.replace(targetRoute);
    } catch (err) {
      setErrorState(mapLoginError(err));
      requestAnimationFrame(() => {
        alertRef.current?.focus();
      });
    } finally {
      setSubmitting(false);
    }
  }

  const hasCredentialError = errorState?.kind === 'invalid';

  return (
    <main lang={htmlLang} dir={dir} className="relative grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Brand panel — always deep navy, in both themes. */}
      <aside className="relative hidden overflow-hidden bg-[hsl(231_42%_7%)] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(70%_60%_at_10%_0%,rgb(99_102_241/0.35),transparent_60%),radial-gradient(60%_60%_at_100%_100%,rgb(139_92_246/0.30),transparent_65%)]" />
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(80%_70%_at_30%_40%,black,transparent)]" />
        <SynapseField className="dark pointer-events-none absolute inset-x-0 bottom-0 h-[55%] w-full opacity-90" />

        <div className="dark relative">
          <BrandLockup size="lg" sub={<span className="text-white/60">Compliance coaching</span>} />
        </div>

        <div className="relative max-w-md">
          <h2 className="text-[34px] font-semibold leading-[1.15] tracking-[-0.03em]">
            Every task, checked against your policy before it ships.
          </h2>
          <p className="mt-4 text-[15px] leading-6 text-white/65">
            SynapRule turns your SOPs into rules, coaches each task before it is submitted, and cites the clause behind every flag.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            {[
              { icon: BookOpenCheck, text: 'Answers cite the exact policy clause' },
              { icon: Workflow, text: 'Rules a reviewer can read, version and roll back' },
              { icon: Languages, text: 'English, Urdu and Roman Urdu' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/45">AI suggests. People decide. Every decision is recorded.</p>
      </aside>

      <div className="relative flex flex-col items-center justify-center px-4 py-16 sm:px-8">
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(60%_40%_at_50%_0%,hsl(var(--brand)/0.08),transparent_70%)] lg:hidden" />
        <div className="absolute end-4 top-4 z-10 flex items-center gap-1">
          <ThemeSwitcher />
          <LanguageSwitcher persistToApi={false} />
        </div>

        <div className="relative w-full max-w-[400px]">
          <div className="mb-8 lg:hidden">
            <BrandLockup size="lg" />
          </div>
          <div className="mb-7">
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-0.025em] text-foreground">{t('login.title')}</h1>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t('login.subtitle')}</p>
          </div>

          <div className="rounded-2xl border bg-card p-6 shadow-raised sm:p-7">
            <div className="mb-5">
              <h2 className="text-[15px] font-semibold">{t('login.cardTitle')}</h2>
              <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{t('login.cardDesc')}</p>
            </div>

            {errorState ? (
              <div
                ref={alertRef}
                tabIndex={-1}
                role="alert"
                aria-live="assertive"
                className="mb-5 outline-none"
              >
                <Alert variant={errorState.kind === 'locked' ? 'warning' : 'destructive'}>
                  {errorState.kind === 'locked' ? (
                    <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  )}
                  <div className="space-y-1">
                    <p className="font-semibold">{errorState.title}</p>
                    <p>{errorState.message}</p>
                  </div>
                </Alert>
              </div>
            ) : null}

            <form method="POST" noValidate onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="email">{t('login.email')}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  enterKeyHint="next"
                  required
                  value={email}
                  aria-invalid={hasCredentialError ? 'true' : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearErrorsOnEdit();
                  }}
                  className="h-10"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">{t('login.password')}</Label>
                <div className="relative flex items-center">
                  <Input
                    id="password"
                    name="password"
                    dir="ltr"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    required
                    value={password}
                    aria-invalid={hasCredentialError ? 'true' : undefined}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearErrorsOnEdit();
                    }}
                    className="h-10 pe-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute end-1 h-8 w-8 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </div>

              <Button type="submit" loading={submitting} className="w-full" size="lg">
                {submitting ? t('login.submitting') : t('login.submit')}
              </Button>
            </form>
          </div>

          <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Accounts lock for 15 minutes after 5 failed attempts.
          </p>
        </div>
      </div>
    </main>
  );
}
