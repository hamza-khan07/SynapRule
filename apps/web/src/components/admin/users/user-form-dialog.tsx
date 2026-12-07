'use client';

import * as React from 'react';
import { Check, FlaskConical, Minus } from 'lucide-react';
import {
  CreateUserRequestSchema,
  Language,
  RoleName,
  type Language as LanguageT,
  type RoleName as RoleNameT,
} from '@synaprule/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { generateTemporaryPassword, validateWith, type FieldErrors } from '@/lib/form';
import { NAV_ITEMS_BY_KEY, ROLE_FALLBACK_MENUS, ROLE_LABELS } from '@/lib/navigation';
import type { PreviewAdminUser } from '@/lib/preview';
import { cn } from '@/lib/utils';

export type UserFormResult =
  | {
      mode: 'create';
      values: { fullName: string; email: string; role: RoleNameT; language: LanguageT; tenantName: string };
    }
  | { mode: 'edit'; userId: string; values: { fullName: string; role: RoleNameT } };

type FormKey = 'fullName' | 'email' | 'password' | 'role' | 'language' | 'tenant';

const ASSIGNABLE_ROLES = Object.values(RoleName).filter((r) => r !== RoleName.PLATFORM_SUPER_ADMIN);

const ROLE_SUMMARIES: Record<RoleNameT, string> = {
  PLATFORM_SUPER_ADMIN: 'Operates the platform across all tenants.',
  TENANT_ADMIN: 'Full control of policies, rules, users and AI governance for the workspace.',
  COMPLIANCE_OFFICER: 'Reviews escalations, signs verdicts and authors rules.',
  FRONTLINE_AGENT: 'Submits tasks for coaching checks and asks the policy copilot.',
  MANAGER: 'Monitors adherence analytics and team members.',
  AUDITOR: 'Read-only access to the tamper-evident audit ledger.',
  INTEGRATION_DEVELOPER: 'Configures API integrations.',
};

/** Every module that appears in any tenant role's menu, in a stable order. */
const PERMISSION_MODULES = Array.from(
  new Set(ASSIGNABLE_ROLES.flatMap((r) => ROLE_FALLBACK_MENUS[r])),
).filter((key) => key !== 'developer-portal');

export function UserFormDialog({
  state,
  onOpenChange,
  tenantOptions,
  existingEmails,
  onSubmit,
}: {
  state: { mode: 'create' } | { mode: 'edit'; user: PreviewAdminUser } | null;
  onOpenChange: (open: boolean) => void;
  tenantOptions: string[];
  existingEmails: string[];
  onSubmit: (result: UserFormResult) => void;
}) {
  const open = state !== null;
  const editing = state?.mode === 'edit' ? state.user : null;
  const idBase = React.useId();
  const fid = (n: string) => `${idBase}-${n}`;

  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [role, setRole] = React.useState<RoleNameT>(RoleName.TENANT_ADMIN);
  const [language, setLanguage] = React.useState<LanguageT>(Language.EN);
  const [tenant, setTenant] = React.useState('');
  const [errors, setErrors] = React.useState<FieldErrors<FormKey>>({});

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    if (editing) {
      setFullName(editing.fullName);
      setEmail(editing.email);
      setRole(editing.role);
      setLanguage(editing.language);
      setTenant(editing.tenantName);
      setPassword('');
    } else {
      setFullName('');
      setEmail('');
      setRole(RoleName.TENANT_ADMIN);
      setLanguage(Language.EN);
      setTenant(tenantOptions[0] ?? '');
      setPassword(generateTemporaryPassword());
    }
  }, [open, editing, tenantOptions]);

  function clear(key: FormKey) {
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (editing) {
      if (fullName.trim().length < 2) {
        setErrors({ fullName: 'Enter a name of at least 2 characters.' });
        return;
      }
      onSubmit({ mode: 'edit', userId: editing.id, values: { fullName: fullName.trim(), role } });
      onOpenChange(false);
      return;
    }

    const result = validateWith(
      CreateUserRequestSchema,
      { fullName, email, password, role, language },
      {
        fullName: 'Enter a name of 2–120 characters.',
        email: 'Enter a valid email address.',
        password: 'Use 8–128 characters.',
      },
    );
    const extra: FieldErrors<FormKey> = {};
    if (existingEmails.includes(email.trim().toLowerCase())) extra.email = 'A user with this email already exists.';
    if (!tenant) extra.tenant = 'Choose a tenant.';
    if (!result.ok || Object.keys(extra).length) {
      setErrors({ ...(result.ok ? {} : (result.errors as FieldErrors<FormKey>)), ...extra });
      return;
    }
    onSubmit({
      mode: 'create',
      values: { fullName: result.data.fullName, email: result.data.email, role: result.data.role, language: result.data.language, tenantName: tenant },
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.fullName}` : 'Add admin user'}</DialogTitle>
            <DialogDescription>
              {editing
                ? 'Change the role to change which modules this person can open.'
                : 'Invite someone to administer a workspace. They sign in with the temporary password.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5 pb-6">
            <Alert variant="warning">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Preview only. The API does not yet expose user creation or role updates, so this change stays in this browser tab.
              </p>
            </Alert>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={fid('name')} label="Full name" error={errors.fullName} required>
                {(p) => (
                  <Input {...p} autoFocus value={fullName} onChange={(e) => { setFullName(e.target.value); clear('fullName'); }} />
                )}
              </Field>
              <Field id={fid('email')} label="Work email" error={errors.email} required>
                {(p) => (
                  <Input
                    {...p}
                    type="email"
                    disabled={Boolean(editing)}
                    value={email}
                    spellCheck={false}
                    onChange={(e) => { setEmail(e.target.value); clear('email'); }}
                  />
                )}
              </Field>
              <Field id={fid('tenant')} label="Assigned tenant" error={errors.tenant} required>
                {(p) => (
                  <Select {...p} disabled={Boolean(editing) || tenantOptions.length <= 1} value={tenant} onChange={(e) => { setTenant(e.target.value); clear('tenant'); }}>
                    {tenantOptions.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {editing ? null : (
                <Field id={fid('language')} label="Preferred language">
                  {(p) => (
                    <Select {...p} value={language} onChange={(e) => setLanguage(e.target.value as LanguageT)}>
                      <option value={Language.EN}>English</option>
                      <option value={Language.UR}>Urdu</option>
                      <option value={Language.ROMAN_URDU}>Roman Urdu</option>
                    </Select>
                  )}
                </Field>
              )}
              {editing ? null : (
                <Field id={fid('password')} label="Temporary password" error={errors.password} hint="8–128 characters." required className="sm:col-span-2">
                  {(p) => (
                    <Input {...p} className="font-mono text-[13px]" value={password} autoComplete="new-password" onChange={(e) => { setPassword(e.target.value); clear('password'); }} />
                  )}
                </Field>
              )}
            </div>

            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Role</legend>
              <div role="radiogroup" aria-label="Role" className="grid gap-2 sm:grid-cols-2">
                {ASSIGNABLE_ROLES.map((r) => {
                  const selected = r === role;
                  return (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setRole(r)}
                      className={cn(
                        'flex flex-col items-start gap-0.5 rounded-lg border px-3.5 py-2.5 text-left transition-[border-color,box-shadow,background-color]',
                        selected ? 'border-primary bg-info-soft/60 shadow-[0_0_0_1px_hsl(var(--primary))]' : 'hover:border-[hsl(220_14%_78%)] hover:bg-muted/40',
                      )}
                    >
                      <span className="text-[13px] font-medium">{ROLE_LABELS[r]}</span>
                      <span className="text-xs leading-4 text-muted-foreground">{ROLE_SUMMARIES[r]}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <p className="mb-2 text-[13px] font-semibold">Permissions for {ROLE_LABELS[role]}</p>
              <ul className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2" aria-label="Module access">
                {PERMISSION_MODULES.map((key) => {
                  const allowed = ROLE_FALLBACK_MENUS[role].includes(key);
                  const item = NAV_ITEMS_BY_KEY[key];
                  return (
                    <li key={key} className="flex items-center gap-2.5 bg-card px-3.5 py-2 text-[13px]">
                      {allowed ? (
                        <Check className="h-3.5 w-3.5 text-success" aria-label="Allowed" />
                      ) : (
                        <Minus className="h-3.5 w-3.5 text-muted-foreground/60" aria-label="Not allowed" />
                      )}
                      <span className={allowed ? 'font-medium' : 'text-muted-foreground'}>{item.label}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">Access is enforced by the API&apos;s role guards, not just hidden in the menu.</p>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save changes' : 'Add user'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
