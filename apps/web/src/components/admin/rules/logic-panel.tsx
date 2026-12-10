'use client';

import * as React from 'react';
import { Braces, Check, CheckCircle2, Copy, FlaskConical, PencilLine, ShieldAlert, Wand2 } from 'lucide-react';
import { evaluateRuleCondition, getReferencedFields, validateJsonLogic, type JsonLogicRule } from '@synaprule/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Segmented } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toaster';
import { prettyJson } from '@/lib/diff';
import { cn } from '@/lib/utils';

type PanelTab = 'json' | 'test';

/** Syntax-highlighted, read-only JSON view (keys, strings, numbers, literals). */
export function JsonView({ value, className }: { value: unknown; className?: string }) {
  const text = prettyJson(value);
  const tokens = React.useMemo(() => {
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi;
    const parts: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    let k = 0;
    while ((m = re.exec(text))) {
      if (m.index > last) parts.push(text.slice(last, m.index));
      if (m[1]) {
        parts.push(
          <span key={k++} className={m[2] ? 'text-[hsl(var(--code-key))]' : 'text-[hsl(var(--code-string))]'}>
            {m[1]}
          </span>,
        );
        if (m[2]) parts.push(m[2]);
      } else if (m[3]) {
        parts.push(<span key={k++} className="text-[hsl(var(--code-op))]">{m[3]}</span>);
      } else if (m[4]) {
        parts.push(<span key={k++} className="text-[hsl(var(--code-number))]">{m[4]}</span>);
      }
      last = re.lastIndex;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
  }, [text]);

  return (
    <pre className={cn('overflow-auto font-mono text-[12.5px] leading-5 text-foreground/85', className)}>
      <code>{tokens}</code>
    </pre>
  );
}

function sampleFor(fields: string[]): string {
  const data: Record<string, unknown> = {};
  for (const path of fields) {
    const parts = path.split('.');
    let cursor: Record<string, unknown> = data;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) cursor[part] = cursor[part] ?? '';
      else {
        cursor[part] = (cursor[part] as Record<string, unknown> | undefined) ?? {};
        cursor = cursor[part] as Record<string, unknown>;
      }
    });
  }
  return prettyJson(data);
}

export interface LogicPanelProps {
  /** Current logic, or null when the builder is incomplete. */
  logic: JsonLogicRule | null;
  /** Problems that prevent building logic from the visual tree. */
  builderBlocked: boolean;
  /** Raw JSON being edited (advanced mode); null = derived from the builder. */
  onApplyJson: (logic: unknown) => void;
  advanced: boolean;
}

export function LogicPanel({ logic, builderBlocked, onApplyJson, advanced }: LogicPanelProps) {
  const [tab, setTab] = React.useState<PanelTab>('json');
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [draftError, setDraftError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const fields = React.useMemo(() => (logic ? getReferencedFields(logic) : []), [logic]);
  const fieldsKey = fields.join('|');
  const [sample, setSample] = React.useState('{}');
  const [sampleTouched, setSampleTouched] = React.useState(false);

  React.useEffect(() => {
    if (!sampleTouched) setSample(sampleFor(fieldsKey ? fieldsKey.split('|') : []));
  }, [fieldsKey, sampleTouched]);

  function startEditing() {
    setDraft(logic ? prettyJson(logic) : '{\n  "and": []\n}');
    setDraftError(null);
    setEditing(true);
  }

  function applyDraft() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(draft);
    } catch (err) {
      setDraftError(`Not valid JSON: ${err instanceof Error ? err.message : 'parse error'}`);
      return;
    }
    const result = validateJsonLogic(parsed);
    if (!result.valid) {
      setDraftError(result.errors.slice(0, 3).join('; '));
      return;
    }
    onApplyJson(parsed);
    setEditing(false);
  }

  const evaluation = React.useMemo(() => {
    if (!logic) return null;
    try {
      const data = JSON.parse(sample) as unknown;
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return { kind: 'error' as const, message: 'Sample data must be a JSON object.' };
      }
      return { kind: 'ok' as const, flagged: evaluateRuleCondition(logic, data as Record<string, unknown>) };
    } catch (err) {
      return { kind: 'error' as const, message: err instanceof Error ? err.message : 'Could not evaluate.' };
    }
  }, [logic, sample]);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-panel">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
        <Segmented
          size="sm"
          label="Logic panel view"
          value={tab}
          onValueChange={(v) => {
            setTab(v);
            setEditing(false);
          }}
          options={[
            { value: 'json', label: <><Braces className="h-3.5 w-3.5" aria-hidden="true" />JSON-Logic</> },
            { value: 'test', label: <><FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />Test</> },
          ]}
        />
        {tab === 'json' && !editing ? (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={!logic}
              onClick={() => {
                if (!logic) return;
                void navigator.clipboard?.writeText(prettyJson(logic)).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }, () => toast.error('Copy failed'));
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button variant="ghost" size="sm" onClick={startEditing}>
              <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </Button>
          </div>
        ) : null}
      </div>

      {tab === 'json' ? (
        editing ? (
          <div className="flex flex-1 flex-col gap-3 p-4">
            <Textarea
              aria-label="JSON-Logic expression"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setDraftError(null);
              }}
              spellCheck={false}
              aria-invalid={draftError ? true : undefined}
              className="min-h-[280px] flex-1 font-mono text-[12.5px] leading-5"
            />
            {draftError ? (
              <Alert variant="destructive">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="break-words">{draftError}</p>
              </Alert>
            ) : (
              <p className="text-xs text-muted-foreground">
                Validated with the same JSON-Logic rules the API enforces (allowed operators, depth, regex safety).
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={applyDraft}>
                Apply JSON
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col">
            <div className="min-h-[240px] flex-1 bg-subtle px-4 py-3.5">
              {logic ? (
                <JsonView value={logic} />
              ) : (
                <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                  <Wand2 className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <p className="mt-2 text-[13px] font-medium">
                    {builderBlocked ? 'Finish the highlighted conditions' : 'Add a condition to see JSON-Logic'}
                  </p>
                  <p className="mt-1 max-w-[260px] text-xs text-muted-foreground">The expression updates live as you build.</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2.5 text-xs text-muted-foreground">
              {advanced ? <span className="font-medium text-warning">Edited as JSON</span> : <span>Generated from the visual builder</span>}
              {fields.length ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Reads</span>
                  {fields.map((f) => (
                    <code key={f} className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground/80">
                      {f}
                    </code>
                  ))}
                </>
              ) : null}
            </div>
          </div>
        )
      ) : (
        <div className="flex flex-1 flex-col gap-3 p-4">
          <p className="text-xs text-muted-foreground">
            Paste a sample submission. The rule runs locally with the same evaluator the API uses; nothing is sent to the server.
          </p>
          <Textarea
            aria-label="Sample submission data (JSON)"
            value={sample}
            onChange={(e) => {
              setSample(e.target.value);
              setSampleTouched(true);
            }}
            spellCheck={false}
            className="min-h-[180px] flex-1 font-mono text-[12.5px] leading-5"
          />
          <div aria-live="polite">
            {!logic ? (
              <p className="text-xs text-muted-foreground">Build a complete rule to test it.</p>
            ) : evaluation?.kind === 'error' ? (
              <Alert variant="destructive">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="break-words">{evaluation.message}</p>
              </Alert>
            ) : evaluation?.flagged ? (
              <Alert variant="warning">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">This submission would be flagged</p>
                  <p>The rule&apos;s conditions are met, so an agent would see this rule&apos;s message.</p>
                </div>
              </Alert>
            ) : (
              <Alert variant="success">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">This submission passes</p>
                  <p>The conditions are not met, so no flag is raised.</p>
                </div>
              </Alert>
            )}
          </div>
          {sampleTouched ? (
            <Button
              variant="link"
              size="sm"
              className="self-start text-xs"
              onClick={() => {
                setSampleTouched(false);
              }}
            >
              Reset sample from referenced fields
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
