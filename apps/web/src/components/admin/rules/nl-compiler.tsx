'use client';

import * as React from 'react';
import { AlertOctagon, ArrowDownToLine, CheckCircle2, Sparkles } from 'lucide-react';
import {
  CompileNaturalLanguageRuleRequestSchema,
  Language,
  type CompileNaturalLanguageRuleResponse,
  type Language as LanguageT,
} from '@synaprule/shared';
import { SeverityBadge } from '@/components/admin/status-badge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, Textarea } from '@/components/ui/input';
import { ApiClientError, describeApiError } from '@/lib/api-client';
import { rulesApi } from '@/lib/api/endpoints';
import { JsonView } from './logic-panel';

const EXAMPLES = [
  'Flag any cash deposit above PKR 2,000,000 when the customer has no verified source of funds.',
  'Flag a new client matter when a conflict check has not been completed or the opposing party is an existing client.',
];

export function NlCompiler({
  policyPackId,
  taskType,
  onUse,
}: {
  policyPackId: string;
  taskType: string;
  onUse: (result: CompileNaturalLanguageRuleResponse) => void;
}) {
  const idBase = React.useId();
  const [text, setText] = React.useState('');
  const [language, setLanguage] = React.useState<LanguageT>(Language.EN);
  const [busy, setBusy] = React.useState(false);
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<string[] | null>(null);
  const [result, setResult] = React.useState<CompileNaturalLanguageRuleResponse | null>(null);

  const missingContext = !policyPackId || !taskType.trim();

  async function compile() {
    setErrors(null);
    const parsed = CompileNaturalLanguageRuleRequestSchema.safeParse({
      policyPackId,
      naturalLanguageText: text,
      language,
      taskType: taskType.trim(),
    });
    if (!parsed.success) {
      const textIssue = parsed.error.issues.find((i) => i.path[0] === 'naturalLanguageText');
      if (textIssue) setFieldError('Describe the rule in 5–1,500 characters.');
      else setErrors(['Choose a policy pack and enter a task type in the rule details first.']);
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const compiled = await rulesApi.compile(parsed.data);
      setResult(compiled);
    } catch (err) {
      const details = err instanceof ApiClientError ? (err.details as { errors?: string[]; error?: string } | undefined) : undefined;
      const list = details?.errors ?? (details?.error ? [details.error] : null);
      setErrors(list && list.length ? [describeApiError(err), ...list] : [describeApiError(err)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Field
        id={`${idBase}-text`}
        label="Describe the rule in plain language"
        error={fieldError}
        hint="English and Urdu are supported. The compiled rule is validated before you can use it, and a person always reviews it before saving."
      >
        {(p) => (
          <Textarea
            {...p}
            rows={5}
            value={text}
            maxLength={1500}
            onChange={(e) => {
              setText(e.target.value);
              setFieldError(null);
            }}
            placeholder={EXAMPLES[0]}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`${idBase}-lang`} label="Language" className="w-44">
          {(p) => (
            <Select {...p} value={language} onChange={(e) => setLanguage(e.target.value as LanguageT)}>
              <option value={Language.EN}>English</option>
              <option value={Language.UR}>Urdu</option>
              <option value={Language.ROMAN_URDU}>Roman Urdu</option>
            </Select>
          )}
        </Field>
        <Button onClick={() => void compile()} loading={busy} disabled={missingContext}>
          {busy ? null : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busy ? 'Compiling…' : 'Compile rule'}
        </Button>
        <span className="tabular ml-auto text-xs text-muted-foreground">{text.length} / 1,500</span>
      </div>
      {missingContext ? (
        <p className="text-xs text-muted-foreground">Choose a policy pack and task type in the rule details to enable compilation.</p>
      ) : null}
      {!text ? (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setText(example)}
              className="rounded-full border bg-card px-3 py-1 text-left text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              {example.length > 64 ? `${example.slice(0, 64)}…` : example}
            </button>
          ))}
        </div>
      ) : null}

      {errors ? (
        <Alert variant="destructive" role="alert">
          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">The rule could not be compiled</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {errors.map((e, i) => (
                <li key={i} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
          </div>
        </Alert>
      ) : null}

      {result ? (
        <div className="overflow-hidden rounded-xl border animate-pop-in">
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-4 py-2.5">
            {result.valid ? (
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Valid JSON-Logic
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-danger">
                <AlertOctagon className="h-4 w-4" aria-hidden="true" /> Needs review
              </span>
            )}
            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              Suggested severity <SeverityBadge severity={result.suggestedSeverity} />
            </span>
          </div>
          <div className="space-y-3 px-4 py-3.5">
            <p className="text-[13px] leading-5">{result.explanation}</p>
            {result.referencedFields.length ? (
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                Reads
                {result.referencedFields.map((f) => (
                  <code key={f} className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground/80">
                    {f}
                  </code>
                ))}
              </p>
            ) : null}
            <div className="rounded-lg border bg-[hsl(220_25%_98.5%)] px-3.5 py-3">
              <JsonView value={result.logic} className="max-h-64" />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-2.5">
            <Button variant="ghost" size="sm" onClick={() => setResult(null)}>
              Discard
            </Button>
            <Button size="sm" disabled={!result.valid} onClick={() => onUse(result)}>
              <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
              Review in builder
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
