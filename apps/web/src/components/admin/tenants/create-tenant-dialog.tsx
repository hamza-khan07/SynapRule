'use client';

import * as React from 'react';
import { Copy, KeyRound, RefreshCw } from 'lucide-react';
import {
  CreateTenantRequestSchema,
  SectorType,
  type CreateTenantRequest,
  type SectorType as SectorTypeT,
  type TenantDto,
} from '@synaprule/shared';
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
import { Switch } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { tenantsApi } from '@/lib/api/endpoints';
import { apiFieldErrors, generateTemporaryPassword, slugify, validateWith, type FieldErrors } from '@/lib/form';
import { humanizeEnum } from '@/lib/format';

type FormKey = keyof CreateTenantRequest | 'form';

interface FormState {
  name: string;
  slug: string;
  domain: string;
  sector: SectorTypeT;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  budgetDaily: string;
  budgetMonthly: string;
  confidenceThreshold: string;
  dataSovereign: boolean;
}

const INITIAL: FormState = {
  name: '',
  slug: '',
  domain: '',
  sector: SectorType.BANKING,
  adminName: '',
  adminEmail: '',
  adminPassword: '',
  budgetDaily: '5',
  budgetMonthly: '100',
  confidenceThreshold: '70',
  dataSovereign: false,
};

export function CreateTenantDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (tenant: TenantDto) => void;
}) {
  const [form, setForm] = React.useState<FormState>(INITIAL);
  const [slugTouched, setSlugTouched] = React.useState(false);
  const [errors, setErrors] = React.useState<FieldErrors<FormKey>>({});
  const [submitting, setSubmitting] = React.useState(false);
  const idBase = React.useId();
  const fid = (name: string) => `${idBase}-${name}`;

  React.useEffect(() => {
    if (open) {
      setForm({ ...INITIAL, adminPassword: generateTemporaryPassword() });
      setSlugTouched(false);
      setErrors({});
    }
  }, [open]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'name' && !slugTouched) next.slug = slugify(String(value));
      return next;
    });
    if (errors[key as FormKey]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const threshold = Number(form.confidenceThreshold);
    const candidate = {
      name: form.name,
      slug: form.slug,
      domain: form.domain,
      sector: form.sector,
      adminName: form.adminName,
      adminEmail: form.adminEmail,
      adminPassword: form.adminPassword,
      budgetDaily: form.budgetDaily === '' ? Number.NaN : Number(form.budgetDaily),
      budgetMonthly: form.budgetMonthly === '' ? Number.NaN : Number(form.budgetMonthly),
      confidenceThreshold: Number.isFinite(threshold) ? threshold / 100 : Number.NaN,
      dataSovereign: form.dataSovereign,
    };
    const result = validateWith<CreateTenantRequest, FormKey>(CreateTenantRequestSchema, candidate, {
      name: 'Enter an organization name of 2–120 characters.',
      slug: 'Use 2–64 lowercase letters, numbers and single hyphens.',
      domain: 'Enter a domain such as bank.example.com.',
      adminName: 'Enter the administrator’s full name.',
      adminEmail: 'Enter a valid email address.',
      adminPassword: 'Use 8–128 characters.',
      budgetDaily: 'Enter a daily budget of $0 or more.',
      budgetMonthly: 'Enter a monthly budget of $0 or more.',
      confidenceThreshold: 'Enter a threshold between 0 and 100%.',
    });
    const extra: FieldErrors<FormKey> = {};
    if (result.ok && result.data.budgetMonthly < result.data.budgetDaily) {
      extra.budgetMonthly = 'The monthly budget must be at least the daily budget.';
    }
    if (!result.ok || Object.keys(extra).length > 0) {
      setErrors({ ...(result.ok ? {} : result.errors), ...extra });
      return;
    }

    setSubmitting(true);
    try {
      const created = await tenantsApi.create(result.data);
      toast.success(`${created.tenant.name} provisioned`, {
        description: `Tenant admin ${created.adminUser.email} can now sign in with the temporary password.`,
      });
      onCreated(created.tenant);
      onOpenChange(false);
    } catch (err) {
      const fieldErrors = apiFieldErrors<FormKey>(err);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      toast.error('Tenant was not created', { description: describeApiError(err) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!submitting ? onOpenChange(next) : undefined)}>
      <DialogContent size="lg">
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>Add new tenant</DialogTitle>
            <DialogDescription>
              Creates an isolated workspace with row-level security and its first tenant administrator.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-6 pb-6">
            <FormSection title="Organization">
              <Field id={fid('name')} label="Organization name" error={errors.name} required className="sm:col-span-2">
                {(p) => (
                  <Input {...p} autoFocus value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="Demo Bank Ltd." />
                )}
              </Field>
              <Field id={fid('slug')} label="Workspace slug" error={errors.slug} hint="Used in URLs and audit records. Cannot be changed later." required>
                {(p) => (
                  <Input
                    {...p}
                    className="font-mono text-[13px]"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      update('slug', e.target.value.toLowerCase());
                    }}
                    placeholder="demo-bank"
                  />
                )}
              </Field>
              <Field id={fid('domain')} label="Organization domain" error={errors.domain} required>
                {(p) => (
                  <Input {...p} value={form.domain} onChange={(e) => update('domain', e.target.value)} placeholder="demobank.example.com" />
                )}
              </Field>
              <Field id={fid('sector')} label="Sector" hint="Sets the policy-pack template defaults.">
                {(p) => (
                  <Select {...p} value={form.sector} onChange={(e) => update('sector', e.target.value as SectorTypeT)}>
                    {Object.values(SectorType).map((s) => (
                      <option key={s} value={s}>
                        {humanizeEnum(s)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </FormSection>

            <FormSection title="Tenant administrator" description="This person receives full admin rights in the new workspace.">
              <Field id={fid('adminName')} label="Full name" error={errors.adminName} required>
                {(p) => <Input {...p} value={form.adminName} onChange={(e) => update('adminName', e.target.value)} autoComplete="off" />}
              </Field>
              <Field id={fid('adminEmail')} label="Work email" error={errors.adminEmail} required>
                {(p) => (
                  <Input {...p} type="email" value={form.adminEmail} onChange={(e) => update('adminEmail', e.target.value)} autoComplete="off" spellCheck={false} />
                )}
              </Field>
              <Field
                id={fid('adminPassword')}
                label="Temporary password"
                error={errors.adminPassword}
                hint="Share it through a secure channel. It is stored only as a bcrypt hash."
                required
                className="sm:col-span-2"
              >
                {(p) => (
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                      <Input
                        {...p}
                        className="pl-8 font-mono text-[13px]"
                        value={form.adminPassword}
                        onChange={(e) => update('adminPassword', e.target.value)}
                        autoComplete="new-password"
                        spellCheck={false}
                      />
                    </div>
                    <Button type="button" variant="outline" size="icon" aria-label="Generate a new password" onClick={() => update('adminPassword', generateTemporaryPassword())}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Copy password"
                      onClick={() => {
                        void navigator.clipboard?.writeText(form.adminPassword).then(
                          () => toast.success('Password copied'),
                          () => toast.error('Copy failed — select the text instead'),
                        );
                      }}
                    >
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </Field>
            </FormSection>

            <FormSection title="AI governance defaults" description="Can be tuned later on the Governance page.">
              <Field id={fid('budgetDaily')} label="Daily budget (USD)" error={errors.budgetDaily}>
                {(p) => (
                  <Input {...p} type="number" min={0} step="0.5" inputMode="decimal" value={form.budgetDaily} onChange={(e) => update('budgetDaily', e.target.value)} />
                )}
              </Field>
              <Field id={fid('budgetMonthly')} label="Monthly budget (USD)" error={errors.budgetMonthly}>
                {(p) => (
                  <Input {...p} type="number" min={0} step="1" inputMode="decimal" value={form.budgetMonthly} onChange={(e) => update('budgetMonthly', e.target.value)} />
                )}
              </Field>
              <Field id={fid('confidenceThreshold')} label="Confidence threshold (%)" error={errors.confidenceThreshold} hint="Below this, AI answers abstain and escalate to a reviewer.">
                {(p) => (
                  <Input {...p} type="number" min={0} max={100} step="1" inputMode="numeric" value={form.confidenceThreshold} onChange={(e) => update('confidenceThreshold', e.target.value)} />
                )}
              </Field>
              <div className="flex items-start justify-between gap-4 rounded-lg border px-3.5 py-3">
                <div>
                  <p id={fid('sovereign-label')} className="text-[13px] font-medium">
                    Data sovereignty
                  </p>
                  <p className="mt-0.5 text-xs leading-4 text-muted-foreground">Route AI calls to the local model only.</p>
                </div>
                <Switch
                  checked={form.dataSovereign}
                  onCheckedChange={(v) => update('dataSovereign', v)}
                  aria-labelledby={fid('sovereign-label')}
                />
              </div>
            </FormSection>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create tenant
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3">
        <span className="block text-[13px] font-semibold">{title}</span>
        {description ? <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span> : null}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
