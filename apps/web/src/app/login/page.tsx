'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Language, LoginRequestSchema } from '@synaprule/shared';
import { LanguageSwitcher } from '@/components/shell/language-switcher';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
    <main
      lang={htmlLang}
      dir={dir}
      className="relative flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10"
    >
      <div className="fixed end-4 top-4 z-10">
        <LanguageSwitcher persistToApi={false} />
      </div>
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t('login.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('login.subtitle')}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t('login.cardTitle')}</CardTitle>
            <CardDescription>
              {t('login.cardDesc')}
            </CardDescription>
          </CardHeader>
          <CardContent>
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
                    className="pe-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute end-0.5 h-8 w-8 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </div>

              <Button type="submit" disabled={submitting} className="w-full" size="lg">
                {submitting ? t('login.submitting') : t('login.submit')}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
