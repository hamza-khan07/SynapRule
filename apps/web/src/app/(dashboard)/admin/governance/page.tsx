'use client';

// FR-4.1..4.7 (UC-03): AI governance — spend budgets, confidence threshold, data sovereignty.
// Loaded and persisted live via /api/v1/governance/settings and /api/v1/governance/usage.

import * as React from 'react';
import {
  AlertTriangle,
  FileCheck2,
  Gauge,
  Info,
  RotateCcw,
  Save,
  ServerCog,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  LlmProviderType,
  UpdateAiGovernanceSettingsRequestSchema,
  type AiGovernanceSettingsDto,
  type AiGovernanceUsageResponse,
  type TenantDto,
} from '@synaprule/shared';
import { BudgetMeter, ColumnChart, meterState } from '@/components/admin/charts';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { ThresholdControl, thresholdLabel } from '@/components/admin/governance/threshold-control';
import { DataSourcePill, ErrorState, PageHeader, Panel, StatStrip } from '@/components/admin/page';
import { MAX_FILE_BYTES } from '@/components/admin/policies/use-policy-library';
import { useSession } from '@/components/shell/session-context';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Skeleton, Switch } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { governanceApi, tenantsApi } from '@/lib/api/endpoints';
import { consumeQueryFlag, validateWith, type FieldErrors } from '@/lib/form';
import { formatBytes, formatDateTime, formatPercent, formatUsd } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

const WARN_AT = 0.8;

interface GovernanceSettings {
  budgetDaily: number;
  budgetMonthly: number;
  confidenceThreshold: number;
  dataSovereign: boolean;
}

interface Draft {
  budgetDaily: string;
  budgetMonthly: string;
  confidenceThreshold: number;
  dataSovereign: boolean;
}

type DraftField = 'budgetDaily' | 'budgetMonthly' | 'confidenceThreshold' | 'form';

function toDraft(s: GovernanceSettings): Draft {
  return {
    budgetDaily: String(s.budgetDaily),
    budgetMonthly: String(s.budgetMonthly),
    confidenceThreshold: s.confidenceThreshold,
    dataSovereign: s.dataSovereign,
  };
}

function pickSettings(s: AiGovernanceSettingsDto): GovernanceSettings {
  return {
    budgetDaily: s.budgetDaily,
    budgetMonthly: s.budgetMonthly,
    confidenceThreshold: s.confidenceThreshold,
    dataSovereign: s.dataSovereign,
  };
}

export default function GovernancePage() {
  const { user, isSuperAdmin, isTenantAdmin } = useSession();
  const canView = isSuperAdmin || isTenantAdmin;

  // Super admin picks any customer tenant; tenant admin sees their own.
  const tenants = useResource(isSuperAdmin ? () => tenantsApi.list() : null, [isSuperAdmin]);
  const ownTenant = useResource(isTenantAdmin ? () => tenantsApi.get(user.tenantId) : null, [isTenantAdmin, user.tenantId]);
  const customerTenants = React.useMemo(
    () => (tenants.data ?? []).filter((t) => t.id !== user.tenantId).sort((a, b) => a.name.localeCompare(b.name)),
    [tenants.data, user.tenantId],
  );

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  React.useEffect(() => {
    const requested = consumeQueryFlag('tenant');
    if (requested) setSelectedId(requested);
  }, []);
  React.useEffect(() => {
    if (!isSuperAdmin || customerTenants.length === 0) return;
    setSelectedId((current) =>
      current && customerTenants.some((t) => t.id === current) ? current : customerTenants[0]!.id,
    );
  }, [isSuperAdmin, customerTenants]);

  const tenant: TenantDto | undefined = isSuperAdmin
    ? customerTenants.find((t) => t.id === selectedId)
    : ownTenant.data ?? undefined;
  const source = isSuperAdmin ? tenants : ownTenant;

  const targetTenantId = tenant?.id;
  const liveSettings = useResource(
    canView && targetTenantId
      ? () => governanceApi.getSettings(isSuperAdmin ? targetTenantId : undefined)
      : null,
    [canView, isSuperAdmin, targetTenantId],
  );
  const liveUsage = useResource(
    canView && targetTenantId
      ? () => governanceApi.getUsage(14, isSuperAdmin ? targetTenantId : undefined)
      : null,
    [canView, isSuperAdmin, targetTenantId],
  );

  if (!canView) {
    return (
      <section aria-labelledby="page-heading" className="space-y-6">
        <PageHeader title="Governance" />
        <ErrorState title="You can’t view governance settings" message="Only platform super admins and tenant admins can manage AI governance." />
      </section>
    );
  }

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Governance"
        meta={<DataSourcePill source="live" />}
        description="Control what the AI may spend and how confident it must be before a verdict is automated instead of sent to a reviewer."
        actions={
          isSuperAdmin ? (
            <div className="flex items-center gap-2">
              <label htmlFor="governance-tenant" className="text-[13px] text-muted-foreground">
                Tenant
              </label>
              <Select
                id="governance-tenant"
                className="w-56"
                value={selectedId ?? ''}
                disabled={customerTenants.length === 0}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {customerTenants.length === 0 ? <option value="">No tenants</option> : null}
                {customerTenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.status === 'SUSPENDED' ? ' (suspended)' : ''}
                  </option>
                ))}
              </Select>
            </div>
          ) : undefined
        }
      />

      {source.initialLoading || (targetTenantId && (liveSettings.initialLoading || liveUsage.initialLoading)) ? (
        <GovernanceSkeleton />
      ) : source.error ? (
        <div className="rounded-xl border bg-card shadow-panel">
          <ErrorState message={describeApiError(source.error)} onRetry={() => void source.reload()} />
        </div>
      ) : liveSettings.error || liveUsage.error ? (
        <div className="rounded-xl border bg-card shadow-panel">
          <ErrorState
            message={describeApiError(liveSettings.error ?? liveUsage.error)}
            onRetry={() => {
              void liveSettings.reload();
              void liveUsage.reload();
            }}
          />
        </div>
      ) : !tenant || !liveSettings.data || !liveUsage.data ? (
        <div className="rounded-xl border bg-card shadow-panel">
          <ErrorState
            title="No tenant to configure"
            message={isSuperAdmin ? 'Create a tenant on the Tenants page first.' : 'Your tenant record could not be found.'}
          />
        </div>
      ) : (
        <GovernanceWorkspace
          key={`${tenant.id}:${liveSettings.data.updatedAt}`}
          tenant={tenant}
          governance={liveSettings.data}
          usage={liveUsage.data}
          onSave={async (next) => {
            const saved = await governanceApi.updateSettings(
              {
                budgetDaily: next.budgetDaily,
                budgetMonthly: next.budgetMonthly,
                confidenceThreshold: next.confidenceThreshold,
                dataSovereign: next.dataSovereign,
                providerOrder: next.dataSovereign
                  ? [LlmProviderType.OLLAMA]
                  : [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
              },
              isSuperAdmin ? tenant.id : undefined,
            );
            liveSettings.mutate(saved);
          }}
        />
      )}
    </section>
  );
}

function GovernanceWorkspace({
  tenant,
  governance,
  usage,
  onSave,
}: {
  tenant: TenantDto;
  governance: AiGovernanceSettingsDto;
  usage: AiGovernanceUsageResponse;
  onSave: (next: GovernanceSettings) => Promise<void>;
}) {
  const settings = React.useMemo(() => pickSettings(governance), [governance]);
  const [draft, setDraft] = React.useState<Draft>(() => toDraft(settings));
  const [errors, setErrors] = React.useState<FieldErrors<DraftField>>({});
  const [confirm, setConfirm] = React.useState<GovernanceSettings | null>(null);

  const dirty =
    draft.budgetDaily !== String(settings.budgetDaily) ||
    draft.budgetMonthly !== String(settings.budgetMonthly) ||
    draft.confidenceThreshold !== settings.confidenceThreshold ||
    draft.dataSovereign !== settings.dataSovereign;

  // Month-end projection from the run rate so far.
  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projectedMonth = (governance.spentMonth / dayOfMonth) * daysInMonth;
  const monthlyFraction = settings.budgetMonthly > 0 ? governance.spentMonth / settings.budgetMonthly : 0;
  const dailyFraction = settings.budgetDaily > 0 ? governance.spentToday / settings.budgetDaily : 0;
  const monthlyState = meterState(monthlyFraction, WARN_AT);
  const dailyState = meterState(dailyFraction, WARN_AT);

  const chartData = usage.series.map((point) => {
    const d = new Date(`${point.date}T00:00:00Z`);
    return {
      label: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
      tick: String(d.getUTCDate()),
      value: point.costUsd,
    };
  });

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    // Budget fields validate against each other, so any edit clears all messages until the next review.
    setErrors({});
  }

  function review() {
    const result = validateWith<unknown, DraftField>(
      UpdateAiGovernanceSettingsRequestSchema,
      {
        budgetDaily: draft.budgetDaily.trim() === '' ? NaN : Number(draft.budgetDaily),
        budgetMonthly: draft.budgetMonthly.trim() === '' ? NaN : Number(draft.budgetMonthly),
        confidenceThreshold: draft.confidenceThreshold,
        dataSovereign: draft.dataSovereign,
      },
      {
        budgetDaily: 'Enter a daily budget between $0 and $10,000.',
        confidenceThreshold: 'Choose a threshold between 10% and 99%.',
      },
    );
    if (!result.ok) {
      const next = { ...result.errors };
      if (next.budgetMonthly && Number(draft.budgetMonthly) < Number(draft.budgetDaily)) {
        next.budgetMonthly = 'The monthly budget must be at least the daily budget.';
      } else if (next.budgetMonthly) {
        next.budgetMonthly = 'Enter a monthly budget between $0 and $100,000.';
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setConfirm({
      budgetDaily: Number(draft.budgetDaily),
      budgetMonthly: Number(draft.budgetMonthly),
      confidenceThreshold: draft.confidenceThreshold,
      dataSovereign: draft.dataSovereign,
    });
  }

  const changes = confirm
    ? ([
        ['Daily budget', formatUsd(settings.budgetDaily), formatUsd(confirm.budgetDaily), settings.budgetDaily !== confirm.budgetDaily],
        ['Monthly budget', formatUsd(settings.budgetMonthly), formatUsd(confirm.budgetMonthly), settings.budgetMonthly !== confirm.budgetMonthly],
        [
          'Confidence threshold',
          formatPercent(settings.confidenceThreshold),
          formatPercent(confirm.confidenceThreshold),
          settings.confidenceThreshold !== confirm.confidenceThreshold,
        ],
        ['Data sovereignty', settings.dataSovereign ? 'On' : 'Off', confirm.dataSovereign ? 'On' : 'Off', settings.dataSovereign !== confirm.dataSovereign],
      ] as const).filter((row) => row[3])
    : [];

  return (
    <div className="space-y-6">
      <StatStrip
        items={[
          {
            label: 'Monthly budget used',
            icon: Wallet,
            value: formatPercent(monthlyFraction),
            tone: monthlyState === 'critical' ? 'danger' : monthlyState === 'warning' ? 'warning' : 'default',
            hint: `${formatUsd(governance.spentMonth)} of ${formatUsd(settings.budgetMonthly)}`,
          },
          {
            label: 'Confidence threshold',
            icon: Gauge,
            value: formatPercent(settings.confidenceThreshold),
            hint: `${thresholdLabel(settings.confidenceThreshold)}: lower-confidence verdicts go to review`,
          },
          {
            label: 'Policy processing limits',
            icon: FileCheck2,
            value: formatBytes(MAX_FILE_BYTES),
            hint: 'Per file · PDF or DOCX only',
          },
        ]}
      />

      {tenant.status === 'SUSPENDED' ? (
        <Alert variant="warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <span className="font-medium">{tenant.name} is suspended.</span> Its users can&rsquo;t sign in and no AI
            requests are made, so these settings have no effect until it is reactivated.
          </p>
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Panel
            title="Budget"
            description="Spend on AI model calls for compliance checks, rule compilation and coaching."
            actions={<DataSourcePill source="live" />}
            bodyClassName="space-y-6 px-5 pb-5"
          >
            {monthlyState !== 'ok' || dailyState !== 'ok' ? (
              <Alert variant={monthlyState === 'critical' || dailyState === 'critical' ? 'destructive' : 'warning'}>
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium">
                    {monthlyState === 'critical' || dailyState === 'critical'
                      ? 'A budget limit has been reached'
                      : 'Spend is approaching a budget limit'}
                  </p>
                  <p>
                    {dailyState !== 'ok' ? `Today: ${formatPercent(dailyFraction)} of the daily limit. ` : ''}
                    {monthlyState !== 'ok' ? `This month: ${formatPercent(monthlyFraction)} of the monthly limit. ` : ''}
                    When a limit is reached, checks fall back to deterministic rules only until the period resets.
                  </p>
                </div>
              </Alert>
            ) : null}

            <div className="grid gap-6 md:grid-cols-2">
              <BudgetMeter label="Today" used={governance.spentToday} limit={settings.budgetDaily} format={formatUsd} warnAt={WARN_AT} />
              <BudgetMeter label="This month" used={governance.spentMonth} limit={settings.budgetMonthly} format={formatUsd} warnAt={WARN_AT} />
            </div>

            <div className="space-y-3 border-t pt-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-medium">Daily spend, last 14 days</h3>
                <p className="text-xs text-muted-foreground">
                  Projected month end{' '}
                  <span className={projectedMonth > settings.budgetMonthly ? 'font-semibold text-warning' : 'font-semibold text-foreground'}>
                    {formatUsd(projectedMonth)}
                  </span>
                  {projectedMonth > settings.budgetMonthly ? ' (over budget)' : ''}
                </p>
              </div>
              <ColumnChart
                title="Daily AI spend, last 14 days"
                data={chartData}
                format={formatUsd}
                reference={{ value: settings.budgetDaily, label: `Daily limit ${formatUsd(settings.budgetDaily)}` }}
              />
              <p className="text-xs text-muted-foreground">Days above the daily limit are shown in amber.</p>
            </div>
          </Panel>

          <Panel
            title="Confidence threshold"
            description="Decides when the AI may issue a verdict on its own and when a human must confirm it."
            bodyClassName="px-5 pb-5"
          >
            <ThresholdControl
              id="confidence-threshold"
              value={draft.confidenceThreshold}
              onChange={(v) => update('confidenceThreshold', v)}
              error={errors.confidenceThreshold}
            />
          </Panel>
        </div>

        {/* Configuration column */}
        <div className="space-y-6 xl:sticky xl:top-20 xl:self-start">
          <Panel
            title="Limits"
            description={`Applies to ${tenant.name}. Warnings show at ${formatPercent(WARN_AT)} of a limit.`}
            bodyClassName="space-y-4 px-5 pb-5"
          >
            <Field id="budget-daily" label="Daily budget (USD)" hint="Up to $10,000. Resets at midnight UTC." error={errors.budgetDaily} required>
              {(props) => (
                <CurrencyInput {...props} value={draft.budgetDaily} onValueChange={(v) => update('budgetDaily', v)} />
              )}
            </Field>
            <Field
              id="budget-monthly"
              label="Monthly budget (USD)"
              hint="Up to $100,000, and at least the daily budget."
              error={errors.budgetMonthly}
              required
            >
              {(props) => (
                <CurrencyInput {...props} value={draft.budgetMonthly} onValueChange={(v) => update('budgetMonthly', v)} />
              )}
            </Field>
            <div className="flex items-start justify-between gap-4 rounded-lg border bg-muted/30 px-3.5 py-3">
              <div>
                <p id="sovereign-label" className="flex items-center gap-1.5 text-[13px] font-medium">
                  <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  Data sovereignty
                </p>
                <p id="sovereign-hint" className="mt-0.5 text-xs leading-5 text-muted-foreground">
                  Only use the self-hosted model. Submissions never leave your infrastructure, but cloud fallback is off.
                </p>
              </div>
              <Switch
                checked={draft.dataSovereign}
                onCheckedChange={(v) => update('dataSovereign', v)}
                aria-labelledby="sovereign-label"
                aria-describedby="sovereign-hint"
              />
            </div>
          </Panel>

          <section className="rounded-xl border bg-card p-5 shadow-panel" aria-label="Save changes">
            <div className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <p>
                Updates apply immediately to AI checks, model routing and abstention thresholds, and are recorded in the audit ledger.
              </p>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Stored settings last changed {formatDateTime(governance.updatedAt)}.</p>
            <div className="mt-4 flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                disabled={!dirty}
                onClick={() => {
                  setDraft(toDraft(settings));
                  setErrors({});
                }}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Reset
              </Button>
              <Button className="flex-1" disabled={!dirty} onClick={review}>
                <Save className="h-4 w-4" aria-hidden="true" />
                Review &amp; save
              </Button>
            </div>
          </section>

          <Panel title="Processing limits" bodyClassName="px-5 pb-5">
            <dl className="space-y-2.5 text-[13px]">
              {[
                ['Maximum file size', formatBytes(MAX_FILE_BYTES)],
                ['Accepted formats', 'PDF, DOCX'],
                ['Model routing', draft.dataSovereign ? 'Self-hosted only' : 'Self-hosted, then cloud'],
                ['On budget exhaustion', 'Deterministic rules only'],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ServerCog className="h-3.5 w-3.5" aria-hidden="true" />
              Set by the platform; not configurable per tenant.
            </p>
          </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Save governance changes for ${tenant.name}?`}
        description="These limits decide how much the AI may spend and which verdicts need a reviewer. Check the changes before saving."
        confirmLabel="Save changes"
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await onSave(confirm);
            toast.success('Governance settings saved', {
              description: `Updated limits and threshold for ${tenant.name}.`,
            });
          } catch (err) {
            toast.error('Settings were not saved', { description: describeApiError(err) });
            throw err;
          }
        }}
      >
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="pb-2 font-medium">Setting</th>
              <th scope="col" className="pb-2 font-medium">Current</th>
              <th scope="col" className="pb-2 font-medium">New</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {changes.map(([name, before, after]) => (
              <tr key={name}>
                <td className="py-2 pr-3">{name}</td>
                <td className="tabular py-2 pr-3 text-muted-foreground line-through decoration-muted-foreground/50">{before}</td>
                <td className="tabular py-2 font-semibold">{after}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {confirm && confirm.confidenceThreshold > settings.confidenceThreshold ? (
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            A higher threshold sends more verdicts to the oversight queue. Make sure reviewers have capacity.
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

function CurrencyInput({
  value,
  onValueChange,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
      <Input
        {...props}
        inputMode="decimal"
        className="tabular pl-6"
        value={value}
        onChange={(e) => onValueChange(e.target.value.replace(/[^0-9.]/g, ''))}
      />
    </div>
  );
}

function GovernanceSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading governance settings">
      <Skeleton className="h-[108px] w-full rounded-xl" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Skeleton className="h-[420px] w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <Skeleton className="h-[480px] w-full rounded-xl" />
      </div>
    </div>
  );
}
