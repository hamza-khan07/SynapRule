'use client';

// Task Form with In-line Coaching (UC-09, FR-5.1, FR-4.6, FR-7.4): POST /api/v1/checks.
// The form is derived from the tenant's active rules (no form templates API yet, G-16).
// TODO(FR-5.1): load task form templates from the API when they exist.

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Lightbulb,
  Plus,
  RotateCcw,
  ShieldQuestion,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  SubmitCoachingCheckRequestSchema,
  type CoachingCheckResponse,
  type FlagDto,
} from '@synaprule/shared';
import { ConfidenceMeter } from '@/components/coaching/citations';
import { FlagCard } from '@/components/coaching/flag-card';
import { ErrorState, PageHeader, Panel } from '@/components/admin/page';
import { useSession } from '@/components/shell/session-context';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Segmented, Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { coachingApi, rulesApi } from '@/lib/api/endpoints';
import { contentLangProps, useLanguage } from '@/lib/i18n';
import { rememberCheck } from '@/lib/recent-checks';
import {
  buildTaskTemplates,
  coerceFieldValue,
  FIELD_NAME_PATTERN,
  humanizeField,
  setPath,
  type TaskField,
} from '@/lib/task-fields';
import { useResource } from '@/lib/use-resource';
import { cn } from '@/lib/utils';

const CUSTOM = '__custom__';

interface ExtraField {
  id: number;
  name: string;
  value: string;
}

export default function CoachingSubmitPage() {
  const { user } = useSession();
  const { t, language, dir, htmlLang } = useLanguage();
  const rules = useResource(() => rulesApi.list(), []);
  const templates = React.useMemo(() => buildTaskTemplates(rules.data ?? []), [rules.data]);

  const [taskChoice, setTaskChoice] = React.useState('');
  const [customTask, setCustomTask] = React.useState('');
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [extras, setExtras] = React.useState<ExtraField[]>([]);
  const [notes, setNotes] = React.useState('');
  const [errors, setErrors] = React.useState<{ taskType?: string; fields?: string; extras?: Record<number, string> }>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CoachingCheckResponse | null>(null);
  const nextId = React.useRef(1);

  React.useEffect(() => {
    if (!taskChoice && templates.length > 0) setTaskChoice(templates[0]!.taskType);
    if (!taskChoice && rules.data && templates.length === 0) setTaskChoice(CUSTOM);
  }, [templates, taskChoice, rules.data]);

  const template = templates.find((tpl) => tpl.taskType === taskChoice);
  const fields: TaskField[] = template?.fields ?? [];
  const taskType = taskChoice === CUSTOM ? customTask.trim() : taskChoice;

  const flagsByField = React.useMemo(() => {
    const map = new Map<string, FlagDto[]>();
    for (const flag of result?.flags ?? []) {
      const key = flag.fieldName ?? '';
      map.set(key, [...(map.get(key) ?? []), flag]);
    }
    return map;
  }, [result]);
  const formFieldNames = new Set([...fields.map((f) => f.name), ...extras.map((e) => e.name.trim())]);
  const generalFlags = (result?.flags ?? []).filter((f) => !f.fieldName || !formFieldNames.has(f.fieldName));

  function resetForm() {
    setValues({});
    setExtras([]);
    setNotes('');
    setErrors({});
    setResult(null);
    setSubmitError(null);
  }

  function updateFlag(updated: FlagDto) {
    setResult((r) => (r ? { ...r, flags: r.flags.map((f) => (f.id === updated.id ? updated : f)) } : r));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!taskType) nextErrors.taskType = t('submit.validation.taskType');

    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      const raw = values[field.name] ?? (field.kind === 'boolean' ? 'false' : '');
      const value = coerceFieldValue(field.kind, raw);
      if (value !== undefined) setPath(payload, field.name, value);
    }
    const extraErrors: Record<number, string> = {};
    for (const extra of extras) {
      const name = extra.name.trim();
      if (!name && !extra.value.trim()) continue;
      if (!FIELD_NAME_PATTERN.test(name)) {
        extraErrors[extra.id] = t('submit.validation.fieldName');
        continue;
      }
      const numeric = Number(extra.value);
      setPath(payload, name, extra.value.trim() !== '' && Number.isFinite(numeric) ? numeric : extra.value);
    }
    if (notes.trim()) payload.notes = notes.trim();
    if (Object.keys(extraErrors).length) nextErrors.extras = extraErrors;
    if (Object.keys(payload).length === 0) nextErrors.fields = t('submit.validation.fields');

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const body = SubmitCoachingCheckRequestSchema.safeParse({
      taskType,
      fields: payload,
      language,
      idempotencyKey: crypto.randomUUID(),
    });
    if (!body.success) {
      setErrors({ taskType: t('submit.validation.taskType') });
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await coachingApi.submitCheck(body.data);
      setResult(response);
      rememberCheck(user.id, {
        checkId: response.checkId,
        taskType,
        checkStatus: response.checkStatus,
        flagCount: response.flags.length,
        createdAt: response.createdAt,
      });
      requestAnimationFrame(() => document.getElementById('check-result')?.focus());
    } catch (err) {
      setSubmitError(describeApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="page-heading" className="space-y-6" lang={htmlLang} dir={dir}>
      <PageHeader title={t('submit.title')} description={t('submit.subtitle')} />

      {rules.error ? (
        <ErrorState message={describeApiError(rules.error)} onRetry={() => void rules.reload()} />
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
          <Panel title={t('submit.taskType')} description={t('submit.taskType.hint')} bodyClassName="space-y-3 px-5 pb-5">
            {rules.initialLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : (
              <>
                {templates.length > 0 && templates.length <= 4 ? (
                  <Segmented
                    label={t('submit.taskType')}
                    value={taskChoice}
                    onValueChange={(v) => {
                      setTaskChoice(v);
                      setResult(null);
                    }}
                    options={[
                      ...templates.map((tpl) => ({ value: tpl.taskType, label: <span dir="ltr" className="font-mono text-[12px]">{tpl.taskType}</span> })),
                      { value: CUSTOM, label: t('submit.taskType.custom') },
                    ]}
                    className="flex-wrap"
                  />
                ) : (
                  <Select
                    aria-label={t('submit.taskType')}
                    value={taskChoice}
                    onChange={(e) => {
                      setTaskChoice(e.target.value);
                      setResult(null);
                    }}
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.taskType} value={tpl.taskType}>
                        {tpl.taskType}
                      </option>
                    ))}
                    <option value={CUSTOM}>{t('submit.taskType.custom')}</option>
                  </Select>
                )}
                {taskChoice === CUSTOM ? (
                  <Input
                    aria-label={t('submit.taskType')}
                    dir="ltr"
                    className="font-mono"
                    placeholder={t('submit.taskType.placeholder')}
                    value={customTask}
                    maxLength={80}
                    aria-invalid={errors.taskType ? true : undefined}
                    onChange={(e) => setCustomTask(e.target.value)}
                  />
                ) : null}
                {errors.taskType ? <p className="text-xs text-danger">{errors.taskType}</p> : null}
              </>
            )}
          </Panel>

          <Panel title={t('submit.fields')} description={fields.length ? t('submit.fields.hint') : t('submit.fields.none')} bodyClassName="space-y-5 px-5 pb-5">
            {fields.map((field) => (
              <div key={field.name} className="space-y-2">
                <TaskFieldInput
                  field={field}
                  value={values[field.name] ?? ''}
                  flagged={(flagsByField.get(field.name) ?? []).some((f) => f.status === 'OPEN')}
                  onChange={(v) => setValues((prev) => ({ ...prev, [field.name]: v }))}
                />
                {(flagsByField.get(field.name) ?? []).map((flag) => (
                  <FlagCard key={flag.id} flag={flag} onUpdated={updateFlag} />
                ))}
              </div>
            ))}

            {extras.map((extra) => (
              <div key={extra.id} className="space-y-2">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-end gap-2">
                  <Field id={`extra-name-${extra.id}`} label={t('submit.fieldName')} error={errors.extras?.[extra.id]}>
                    {(props) => (
                      <Input
                        {...props}
                        dir="ltr"
                        className="font-mono text-[13px]"
                        placeholder="customer.segment"
                        value={extra.name}
                        onChange={(e) => setExtras((xs) => xs.map((x) => (x.id === extra.id ? { ...x, name: e.target.value } : x)))}
                      />
                    )}
                  </Field>
                  <Field id={`extra-value-${extra.id}`} label={t('submit.value')}>
                    {(props) => (
                      <Input
                        {...props}
                        value={extra.value}
                        onChange={(e) => setExtras((xs) => xs.map((x) => (x.id === extra.id ? { ...x, value: e.target.value } : x)))}
                      />
                    )}
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${extra.name || 'field'}`}
                    className={errors.extras?.[extra.id] ? 'mb-5' : undefined}
                    onClick={() => setExtras((xs) => xs.filter((x) => x.id !== extra.id))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                {(flagsByField.get(extra.name.trim()) ?? []).map((flag) => (
                  <FlagCard key={flag.id} flag={flag} onUpdated={updateFlag} />
                ))}
              </div>
            ))}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExtras((xs) => [...xs, { id: nextId.current++, name: '', value: '' }])}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('submit.addField')}
            </Button>

            <Field id="check-notes" label={t('submit.notes')} hint={t('submit.notes.hint')} optional={t('common.optional')}>
              {(props) => <Textarea {...props} rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
            </Field>

            {errors.fields ? (
              <p className="flex items-center gap-1.5 text-xs text-danger" role="alert">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {errors.fields}
              </p>
            ) : null}
          </Panel>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={resetForm} disabled={submitting}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t('submit.reset')}
            </Button>
            <Button type="submit" loading={submitting} disabled={rules.initialLoading}>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              {submitting ? t('submit.running') : t('submit.run')}
            </Button>
          </div>
        </form>

        <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start" aria-live="polite">
          {submitError ? (
            <Alert variant="destructive">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-medium">{t('submit.result.error')}</p>
                <p>{submitError}</p>
              </div>
            </Alert>
          ) : null}
          {result ? (
            <CheckResult result={result} generalFlags={generalFlags} onFlagUpdated={updateFlag} />
          ) : submitting ? (
            <Skeleton className="h-48 w-full rounded-xl" />
          ) : (
            <div className="rounded-xl border border-dashed bg-card/60 p-6 text-center">
              <ClipboardCheck className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
              <p className="mt-3 text-[13px] text-muted-foreground">{t('submit.subtitle')}</p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

function TaskFieldInput({
  field,
  value,
  flagged,
  onChange,
}: {
  field: TaskField;
  value: string;
  flagged: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useLanguage();
  const id = `task-field-${field.name.replace(/\./g, '-')}`;
  const label = (
    <span className="flex items-baseline gap-2">
      {humanizeField(field.name)}
      <code className="font-mono text-[11px] font-normal text-muted-foreground" dir="ltr">
        {field.name}
      </code>
    </span>
  );
  const flaggedClass = flagged ? 'border-danger/60 focus-visible:ring-danger/30' : undefined;

  if (field.kind === 'boolean') {
    return (
      <div className="space-y-1.5">
        <p id={`${id}-label`} className="text-sm font-medium">
          {label}
        </p>
        <Segmented
          label={humanizeField(field.name)}
          value={value === 'true' ? 'true' : 'false'}
          onValueChange={onChange}
          options={[
            { value: 'true', label: t('submit.yes') },
            { value: 'false', label: t('submit.no') },
          ]}
          className={cn(flagged && 'border-danger/60')}
        />
      </div>
    );
  }

  return (
    <Field id={id} label={label}>
      {(props) =>
        field.kind === 'choice' ? (
          <Select {...props} value={value} onChange={(e) => onChange(e.target.value)} className={flaggedClass} aria-invalid={flagged || undefined}>
            <option value="">—</option>
            {(field.options ?? []).map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        ) : (
          <Input
            {...props}
            dir={field.kind === 'number' ? 'ltr' : 'auto'}
            inputMode={field.kind === 'number' ? 'decimal' : undefined}
            className={cn(field.kind === 'number' && 'tabular', flaggedClass)}
            aria-invalid={flagged || undefined}
            value={value}
            onChange={(e) => onChange(field.kind === 'number' ? e.target.value.replace(/[^0-9.-]/g, '') : e.target.value)}
          />
        )
      }
    </Field>
  );
}

function CheckResult({
  result,
  generalFlags,
  onFlagUpdated,
}: {
  result: CoachingCheckResponse;
  generalFlags: FlagDto[];
  onFlagUpdated: (flag: FlagDto) => void;
}) {
  const { t, language } = useLanguage();
  const openCount = result.flags.filter((f) => f.status === 'OPEN').length;
  const tone =
    result.checkStatus === 'COMPLIANT'
      ? { icon: CheckCircle2, cls: 'border-success/25 bg-success-soft', iconCls: 'text-success', title: t('submit.result.compliant'), body: t('submit.result.compliantBody') }
      : result.checkStatus === 'ABSTAINED' || result.abstained
        ? { icon: ShieldQuestion, cls: 'border-info/25 bg-info-soft', iconCls: 'text-info', title: t('submit.result.abstained'), body: t('submit.result.abstainedBody') }
        : result.checkStatus === 'ERROR'
          ? { icon: XCircle, cls: 'border-danger/25 bg-danger-soft', iconCls: 'text-danger', title: t('submit.result.error'), body: '' }
          : openCount === 0
            ? { icon: CheckCircle2, cls: 'border-info/25 bg-info-soft', iconCls: 'text-info', title: t('submit.result.settled'), body: t('submit.result.settledBody') }
            : {
                icon: AlertTriangle,
                cls: 'border-warning/25 bg-warning-soft',
                iconCls: 'text-warning',
                title: openCount === 1 ? t('submit.result.flaggedOne') : t('submit.result.flagged', { count: openCount }),
                body: t('submit.result.flaggedBody'),
              };
  const Icon = tone.icon;

  return (
    <div id="check-result" tabIndex={-1} className="animate-fade-in space-y-4 focus:outline-none">
      <div className={cn('rounded-xl border p-5', tone.cls)}>
        <div className="flex items-start gap-3">
          <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', tone.iconCls)} aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold">{tone.title}</h2>
            {tone.body ? <p className="mt-1 text-[13px] leading-6 text-foreground/80">{tone.body}</p> : null}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-foreground/10 pt-3 text-xs text-muted-foreground">
          <span>{t('submit.result.tier', { tier: t(`tier.${result.tierUsed}`) })}</span>
          <ConfidenceMeter value={result.confidence} />
        </div>
      </div>

      {generalFlags.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-[13px] font-semibold">{t('submit.generalFlags')}</h3>
          {generalFlags.map((flag) => (
            <FlagCard key={flag.id} flag={flag} onUpdated={onFlagUpdated} />
          ))}
        </div>
      ) : null}

      {result.suggestions.length > 0 ? (
        <div className="rounded-xl border bg-card p-4 shadow-panel">
          <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Lightbulb className="h-4 w-4 text-primary" aria-hidden="true" />
            {t('submit.suggestions')}
          </h3>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-[13px] leading-6" {...contentLangProps(language)}>
            {result.suggestions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="rounded-lg border bg-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground" {...contentLangProps(language)}>
        {result.advisoryNotice}
      </p>
    </div>
  );
}
