'use client';

import * as React from 'react';
import { AlertTriangle, Code2, Lock, MessageSquareText, Sparkles, Workflow } from 'lucide-react';
import {
  CreateRuleRequestSchema,
  Severity,
  validateJsonLogic,
  type CompileNaturalLanguageRuleResponse,
  type JsonLogicRule,
  type PolicyPackDto,
  type RuleDto,
  type Severity as SeverityT,
} from '@synaprule/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Switch, TabPanel, Tabs } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { rulesApi } from '@/lib/api/endpoints';
import { apiFieldErrors, validateWith, type FieldErrors } from '@/lib/form';
import {
  countConditions,
  createCondition,
  createGroup,
  describeNode,
  fromJsonLogic,
  toJsonLogic,
  validateTree,
  type GroupNode,
} from '@/lib/rule-builder';
import { SEVERITY_META } from '@/lib/status';
import { ClausePicker } from './clause-picker';
import { LogicBuilder } from './logic-builder';
import { LogicPanel } from './logic-panel';
import { NlCompiler } from './nl-compiler';

type FormKey = 'name' | 'description' | 'policyPackId' | 'taskType' | 'severity' | 'message' | 'citedClauseIds' | 'logic';
type AuthorTab = 'builder' | 'nl';

export interface RuleEditorProps {
  mode: 'create' | 'version';
  packs: PolicyPackDto[];
  /** Existing rule when creating a new version. */
  rule?: RuleDto;
  fieldSuggestions: string[];
  onSaved: (rule: RuleDto, activated: boolean) => void;
  onCancel: () => void;
}

function initialTree(rule?: RuleDto): { root: GroupNode; advanced: unknown | null } {
  if (!rule) return { root: createGroup({ children: [createCondition()] }), advanced: null };
  const parsed = fromJsonLogic(rule.latestVersion.logic);
  return parsed ? { root: parsed, advanced: null } : { root: createGroup(), advanced: rule.latestVersion.logic };
}

export function RuleEditor({ mode, packs, rule, fieldSuggestions, onSaved, onCancel }: RuleEditorProps) {
  const idBase = React.useId();
  const fid = (n: string) => `${idBase}-${n}`;
  const latest = rule?.latestVersion;

  const [name, setName] = React.useState(rule?.name ?? '');
  const [description, setDescription] = React.useState(rule?.description ?? '');
  const [policyPackId, setPolicyPackId] = React.useState(rule?.policyPackId ?? packs[0]?.id ?? '');
  const [taskType, setTaskType] = React.useState(rule?.taskType ?? '');
  const [severity, setSeverity] = React.useState<SeverityT>(latest?.severity ?? Severity.MEDIUM);
  const [severityTouched, setSeverityTouched] = React.useState(Boolean(rule));
  const [nonOverridable, setNonOverridable] = React.useState(latest?.nonOverridable ?? false);
  const [message, setMessage] = React.useState(latest?.message ?? '');
  const [citedClauseIds, setCitedClauseIds] = React.useState<string[]>(latest?.citedClauseIds ?? []);

  const initial = React.useMemo(() => initialTree(rule), [rule]);
  const [root, setRoot] = React.useState<GroupNode>(initial.root);
  const [advancedLogic, setAdvancedLogic] = React.useState<unknown | null>(initial.advanced);
  const [tab, setTab] = React.useState<AuthorTab>('builder');
  const [errors, setErrors] = React.useState<FieldErrors<FormKey>>({});
  const [showIssues, setShowIssues] = React.useState(false);
  const [saving, setSaving] = React.useState<'draft' | 'activate' | null>(null);

  React.useEffect(() => {
    if (!policyPackId && packs[0]) setPolicyPackId(packs[0].id);
  }, [packs, policyPackId]);

  const advanced = advancedLogic !== null;
  const issues = React.useMemo(() => (advanced ? [] : validateTree(root)), [advanced, root]);
  const logic: JsonLogicRule | null = advanced
    ? (advancedLogic as JsonLogicRule)
    : issues.length === 0
      ? toJsonLogic(root)
      : null;

  function applyLogic(parsed: unknown, source: 'json' | 'nl') {
    const tree = fromJsonLogic(parsed);
    if (tree) {
      setRoot(tree);
      setAdvancedLogic(null);
    } else {
      setAdvancedLogic(parsed);
      toast.info(source === 'nl' ? 'Compiled rule loaded as JSON' : 'Logic kept as JSON', {
        description: 'It uses expressions the visual builder cannot display. You can still review, test and save it.',
      });
    }
    setErrors((prev) => ({ ...prev, logic: undefined }));
  }

  function applyCompiled(result: CompileNaturalLanguageRuleResponse) {
    applyLogic(result.logic, 'nl');
    if (!severityTouched) setSeverity(result.suggestedSeverity);
    setTab('builder');
    toast.success('Compiled rule ready for review', {
      description: 'Check each condition and test it before saving. AI output is never activated without your review.',
    });
  }

  function validateAll(): { ok: boolean; errors: FieldErrors<FormKey> } {
    const next: FieldErrors<FormKey> = {};
    const trimmed = { name: name.trim(), taskType: taskType.trim(), message: message.trim() };
    if (trimmed.name.length < 2 || trimmed.name.length > 160) next.name = 'Enter a rule name of 2–160 characters.';
    if (!policyPackId) next.policyPackId = 'Choose the policy pack this rule enforces.';
    if (trimmed.taskType.length < 1 || trimmed.taskType.length > 80) next.taskType = 'Enter the task type this rule applies to.';
    if (trimmed.message.length < 3 || trimmed.message.length > 500) next.message = 'Write a 3–500 character message for agents.';
    if (description.trim().length > 1000) next.description = 'Keep the description under 1,000 characters.';
    if (citedClauseIds.length === 0) next.citedClauseIds = 'Cite at least one policy clause so flags are explainable.';
    if (!logic) next.logic = advanced ? 'The JSON-Logic is invalid.' : 'Complete every condition in the builder.';
    else {
      const check = validateJsonLogic(logic);
      if (!check.valid) next.logic = check.errors[0] ?? 'The JSON-Logic is invalid.';
    }
    return { ok: Object.keys(next).length === 0, errors: next };
  }

  async function save(activate: boolean) {
    setShowIssues(true);
    const check = validateAll();
    setErrors(check.errors);
    if (!check.ok || !logic) {
      toast.error('Fix the highlighted fields before saving');
      return;
    }
    setSaving(activate ? 'activate' : 'draft');
    try {
      let saved: RuleDto;
      if (mode === 'create') {
        const body = validateWith(CreateRuleRequestSchema, {
          policyPackId,
          name: name.trim(),
          description: description.trim() || undefined,
          taskType: taskType.trim(),
          severity,
          nonOverridable,
          message: message.trim(),
          logic,
          citedClauseIds,
        });
        if (!body.ok) {
          setErrors(body.errors as FieldErrors<FormKey>);
          return;
        }
        saved = await rulesApi.create(body.data);
      } else {
        saved = await rulesApi.createVersion(rule!.id, {
          name: name.trim(),
          description: description.trim() || null,
          taskType: taskType.trim(),
          severity,
          nonOverridable,
          message: message.trim(),
          logic,
          citedClauseIds,
        });
      }
      if (activate) {
        saved = await rulesApi.activate(saved.id, saved.latestVersion.id);
      }
      toast.success(
        activate
          ? `${saved.name} v${saved.latestVersion.versionNumber} is active`
          : `${saved.name} v${saved.latestVersion.versionNumber} saved as draft`,
        { description: activate ? 'New submissions are evaluated against this version.' : 'Activate it from version history when ready.' },
      );
      onSaved(saved, activate);
    } catch (err) {
      const fieldErrors = apiFieldErrors<FormKey>(err);
      if (Object.keys(fieldErrors).length) setErrors(fieldErrors);
      toast.error('Rule was not saved', { description: describeApiError(err) });
    } finally {
      setSaving(null);
    }
  }

  const summary = logic && !advanced ? describeNode(root) : null;
  const conditionCount = advanced ? null : countConditions(root);

  return (
    <div className="space-y-6 pb-24">
      <section className="rounded-xl border bg-card shadow-panel" aria-labelledby={fid('details-title')}>
        <header className="flex items-center gap-2.5 border-b px-5 py-3.5">
          <MessageSquareText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 id={fid('details-title')} className="text-[15px] font-semibold">
            Rule details
          </h2>
        </header>
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <Field id={fid('name')} label="Rule name" error={errors.name} required>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder="Large cash deposit without source of funds" />}
          </Field>
          <Field id={fid('task')} label="Task type" error={errors.taskType} hint="The submission form this rule checks, e.g. cash_deposit." required>
            {(p) => (
              <Input {...p} className="font-mono text-[13px]" value={taskType} onChange={(e) => setTaskType(e.target.value)} placeholder="cash_deposit" spellCheck={false} />
            )}
          </Field>
          <Field
            id={fid('pack')}
            label="Policy pack"
            error={errors.policyPackId}
            hint={mode === 'version' ? 'A rule stays in the pack it was created in.' : undefined}
            required
          >
            {(p) => (
              <Select
                {...p}
                disabled={mode === 'version'}
                value={policyPackId}
                onChange={(e) => {
                  setPolicyPackId(e.target.value);
                  setCitedClauseIds([]);
                }}
              >
                {packs.length === 0 ? <option value="">No policy packs</option> : null}
                {packs.map((pack) => (
                  <option key={pack.id} value={pack.id}>
                    {pack.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={fid('severity')} label="Severity" error={errors.severity}>
            {(p) => (
              <Select
                {...p}
                value={severity}
                onChange={(e) => {
                  setSeverity(e.target.value as SeverityT);
                  setSeverityTouched(true);
                }}
              >
                {Object.values(Severity).map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_META[s].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id={fid('message')} label="Message shown to agents" error={errors.message} required className="md:col-span-2">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Deposits above PKR 2M need a verified source of funds before posting (AML §3.2)."
              />
            )}
          </Field>
          <Field id={fid('clauses')} label="Cited policy clauses" error={errors.citedClauseIds} required className="md:col-span-2">
            {(p) => (
              <ClausePicker
                id={p.id}
                policyPackId={policyPackId}
                value={citedClauseIds}
                onChange={(ids) => {
                  setCitedClauseIds(ids);
                  setErrors((prev) => ({ ...prev, citedClauseIds: undefined }));
                }}
                invalid={Boolean(errors.citedClauseIds)}
                describedBy={p['aria-describedby']}
              />
            )}
          </Field>
          <Field id={fid('desc')} label="Internal description" optional error={errors.description} className="md:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
          <div className="flex items-start justify-between gap-4 rounded-lg border px-4 py-3 md:col-span-2">
            <div className="flex gap-3">
              <Lock className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <div>
                <p id={fid('block-label')} className="text-[13px] font-medium">
                  Block submission (non-overridable)
                </p>
                <p className="mt-0.5 text-xs leading-4 text-muted-foreground">
                  Agents cannot override this flag with a justification. Use for hard regulatory stops.
                </p>
              </div>
            </div>
            <Switch checked={nonOverridable} onCheckedChange={setNonOverridable} aria-labelledby={fid('block-label')} />
          </div>
        </div>
      </section>

      <section aria-labelledby={fid('logic-title')} className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id={fid('logic-title')} className="text-[15px] font-semibold">
              Rule logic
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              A submission is flagged when this logic evaluates to true.
            </p>
          </div>
          <Tabs
            idBase={fid('author')}
            label="Authoring method"
            value={tab}
            onValueChange={setTab}
            className="border-b-0"
            items={[
              { value: 'builder', label: <><Workflow className="h-3.5 w-3.5" aria-hidden="true" />Visual builder</> },
              { value: 'nl', label: <><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Natural language</> },
            ]}
          />
        </div>

        {errors.logic ? (
          <Alert variant="destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{errors.logic}</p>
          </Alert>
        ) : null}

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
          <div>
            <TabPanel idBase={fid('author')} value="builder" active={tab === 'builder'}>
              {advanced ? (
                <div className="rounded-xl border bg-card p-6 shadow-panel">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-muted/50">
                      <Code2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-[13px] font-semibold">This rule is edited as JSON</p>
                      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                        It uses JSON-Logic expressions the visual builder cannot display, such as arithmetic or if/else. Edit and test it in
                        the panel on the right, or start over in the visual builder.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-4"
                        onClick={() => {
                          setAdvancedLogic(null);
                          setRoot(createGroup({ children: [createCondition()] }));
                        }}
                      >
                        Start over in visual builder
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <LogicBuilder
                  root={root}
                  onChange={setRoot}
                  issues={issues}
                  showIssues={showIssues}
                  fieldSuggestions={fieldSuggestions}
                />
              )}
            </TabPanel>
            <TabPanel idBase={fid('author')} value="nl" active={tab === 'nl'}>
              <div className="rounded-xl border bg-card p-5 shadow-panel">
                <NlCompiler policyPackId={policyPackId} taskType={taskType} onUse={applyCompiled} />
              </div>
            </TabPanel>
          </div>
          <div className="xl:sticky xl:top-20">
            <LogicPanel
              logic={logic}
              builderBlocked={!advanced && issues.length > 0 && conditionCount !== 0}
              advanced={advanced}
              onApplyJson={(parsed) => applyLogic(parsed, 'json')}
            />
          </div>
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85 lg:left-[var(--sidebar-width,248px)]">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground" title={summary ?? undefined}>
            {summary ? (
              <>
                <span className="font-medium text-foreground">Flags when </span>
                {summary}
              </>
            ) : advanced ? (
              'Logic defined as JSON'
            ) : (
              'Complete the conditions to preview the rule'
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" onClick={onCancel} disabled={saving !== null}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void save(false)} loading={saving === 'draft'} disabled={saving !== null}>
              {mode === 'create' ? 'Save as draft' : 'Save new version'}
            </Button>
            <Button onClick={() => void save(true)} loading={saving === 'activate'} disabled={saving !== null}>
              Save and activate
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
