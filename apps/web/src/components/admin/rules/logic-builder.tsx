'use client';

import * as React from 'react';
import { AlertCircle, Brackets, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Segmented, Switch } from '@/components/ui/primitives';
import { Tooltip } from '@/components/ui/tooltip';
import {
  OPERATORS,
  createCondition,
  createGroup,
  updateNode,
  type BuildIssue,
  type Combinator,
  type ConditionNode,
  type GroupNode,
  type Operator,
  type RuleNode,
  type ValueType,
} from '@/lib/rule-builder';
import { cn } from '@/lib/utils';

const MAX_DEPTH = 4;

const RAIL: Record<Combinator, { color: string; pill: string; label: string }> = {
  and: { color: 'hsl(230 63% 50% / 0.45)', pill: 'border-primary/25 bg-info-soft text-primary', label: 'AND' },
  or: { color: 'hsl(32 90% 45% / 0.5)', pill: 'border-warning/30 bg-warning-soft text-warning', label: 'OR' },
};

export interface LogicBuilderProps {
  root: GroupNode;
  onChange: (root: GroupNode) => void;
  issues: BuildIssue[];
  /** Show validation messages (after the first save attempt). */
  showIssues: boolean;
  fieldSuggestions: string[];
}

export function LogicBuilder({ root, onChange, issues, showIssues, fieldSuggestions }: LogicBuilderProps) {
  const datalistId = React.useId();
  const issueMap = React.useMemo(() => new Map(issues.map((i) => [i.nodeId, i.message])), [issues]);

  const ctx: BuilderCtx = {
    root,
    issueMap: showIssues ? issueMap : new Map(),
    datalistId,
    update: (id, fn) => onChange(updateNode(root, id, fn)),
  };

  return (
    <div>
      <GroupEditor group={root} depth={0} ctx={ctx} />
      <datalist id={datalistId}>
        {fieldSuggestions.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
    </div>
  );
}

interface BuilderCtx {
  root: GroupNode;
  issueMap: Map<string, string>;
  datalistId: string;
  update: (id: string, fn: (node: RuleNode) => RuleNode | null) => void;
}

function GroupEditor({ group, depth, ctx }: { group: GroupNode; depth: number; ctx: BuilderCtx }) {
  const rail = RAIL[group.combinator];
  const isRoot = depth === 0;
  const issue = ctx.issueMap.get(group.id);

  const setGroup = (patch: Partial<GroupNode>) => ctx.update(group.id, (n) => ({ ...(n as GroupNode), ...patch }));
  const addChild = (child: RuleNode) =>
    ctx.update(group.id, (n) => ({ ...(n as GroupNode), children: [...(n as GroupNode).children, child] }));

  return (
    <div
      className={cn(
        'rounded-xl border bg-card',
        isRoot ? 'shadow-panel' : 'bg-[hsl(220_20%_98.5%)]',
        issue && 'border-danger/40',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3.5 py-2.5">
        <span className="text-[13px] font-medium">{isRoot ? 'Flag the submission when' : 'Group:'}</span>
        <Segmented
          size="sm"
          label="Combine conditions with"
          value={group.combinator}
          onValueChange={(v) => setGroup({ combinator: v })}
          options={[
            { value: 'and', label: 'all of' },
            { value: 'or', label: 'any of' },
          ]}
        />
        <span className="text-[13px] text-muted-foreground">these are true</span>
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={group.negated} onCheckedChange={(v) => setGroup({ negated: v })} aria-label="Negate this group" />
          Negate
        </label>
        {!isRoot ? (
          <Tooltip content="Remove group">
            <Button variant="ghost" size="icon-sm" aria-label="Remove group" onClick={() => ctx.update(group.id, () => null)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>
        ) : null}
      </div>

      <div className="px-3.5 pb-3 pt-3">
        {group.negated ? (
          <p className="mb-2.5 rounded-md bg-muted/70 px-2.5 py-1.5 text-xs text-muted-foreground">
            Negated: this group matches when its conditions are <span className="font-medium text-foreground">not</span> met.
          </p>
        ) : null}

        {group.children.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-6 text-center">
            <p className="text-[13px] font-medium">No conditions yet</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Add a condition on a submission field, for example transaction.amount.</p>
          </div>
        ) : (
          <ol className="logic-rail space-y-0 pl-7" style={{ ['--rail-color' as string]: rail.color }}>
            {group.children.map((child, index) => (
              <li key={child.id} className="relative">
                {index > 0 ? (
                  <div className="relative -ml-7 flex h-7 items-center">
                    <span
                      className={cn(
                        'relative z-[1] ml-[3px] rounded border px-1 text-[10px] font-semibold leading-4 tracking-wide',
                        rail.pill,
                      )}
                    >
                      {rail.label}
                    </span>
                  </div>
                ) : null}
                <span
                  aria-hidden="true"
                  className="absolute -left-[13px] h-px w-3"
                  style={{ background: rail.color, top: index > 0 ? 46 : 18 }}
                />
                {child.type === 'group' ? (
                  <GroupEditor group={child} depth={depth + 1} ctx={ctx} />
                ) : (
                  <ConditionEditor node={child} ctx={ctx} />
                )}
              </li>
            ))}
          </ol>
        )}

        {issue ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-danger">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> {issue}
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2 pl-7">
          <Button variant="outline" size="sm" onClick={() => addChild(createCondition())}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add condition
          </Button>
          {depth < MAX_DEPTH - 1 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                addChild(createGroup({ combinator: group.combinator === 'and' ? 'or' : 'and', children: [createCondition()] }))
              }
            >
              <Brackets className="h-3.5 w-3.5" aria-hidden="true" />
              Add group
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const OPERATOR_ORDER: Operator[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'matches',
  'is_present',
  'is_empty',
];

function ConditionEditor({ node, ctx }: { node: ConditionNode; ctx: BuilderCtx }) {
  const issue = ctx.issueMap.get(node.id);
  const meta = OPERATORS[node.operator];
  const set = (patch: Partial<ConditionNode>) => ctx.update(node.id, (n) => ({ ...(n as ConditionNode), ...patch }));

  function changeType(valueType: ValueType) {
    const operator = OPERATORS[node.operator].types.includes(valueType) ? node.operator : 'eq';
    set({ valueType, operator, value: valueType === 'boolean' ? 'true' : node.valueType === 'boolean' ? '' : node.value });
  }

  return (
    <div
      className={cn(
        'group/cond rounded-lg border bg-card px-2.5 py-2 transition-shadow hover:shadow-panel',
        issue && 'border-danger/40 bg-danger-soft/30',
      )}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.25fr)_88px_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Input
          aria-label="Field"
          list={ctx.datalistId}
          value={node.field}
          onChange={(e) => set({ field: e.target.value })}
          placeholder="field.path"
          spellCheck={false}
          aria-invalid={issue === 'Choose a field.' || undefined}
          className="h-8 font-mono text-[12.5px]"
        />
        <Select aria-label="Value type" value={node.valueType} onChange={(e) => changeType(e.target.value as ValueType)} className="h-8 text-[13px]">
          <option value="text">Text</option>
          <option value="number">Number</option>
          <option value="boolean">Yes/No</option>
        </Select>
        <Select
          aria-label="Operator"
          value={node.operator}
          onChange={(e) => set({ operator: e.target.value as Operator })}
          className="h-8 text-[13px]"
        >
          {OPERATOR_ORDER.filter((op) => OPERATORS[op].types.includes(node.valueType)).map((op) => (
            <option key={op} value={op}>
              {OPERATORS[op].label}
            </option>
          ))}
        </Select>
        {meta.needsValue ? (
          node.valueType === 'boolean' ? (
            <Select aria-label="Value" value={node.value || 'true'} onChange={(e) => set({ value: e.target.value })} className="h-8 text-[13px]">
              <option value="true">true</option>
              <option value="false">false</option>
            </Select>
          ) : (
            <Input
              aria-label={meta.list ? 'Values, separated by commas' : 'Value'}
              value={node.value}
              inputMode={node.valueType === 'number' && !meta.list ? 'decimal' : undefined}
              onChange={(e) => set({ value: e.target.value })}
              placeholder={meta.list ? 'A, B, C' : node.operator === 'matches' ? '^PK\\d{2}' : node.valueType === 'number' ? '0' : 'value'}
              className={cn('h-8 text-[13px]', node.operator === 'matches' && 'font-mono text-[12.5px]')}
              aria-invalid={(issue && issue !== 'Choose a field.') || undefined}
            />
          )
        ) : (
          <div className="flex h-8 items-center rounded-md border border-dashed px-2.5 text-xs text-muted-foreground">No value needed</div>
        )}
        <div className="flex justify-end">
          <Tooltip content="Remove condition">
            <Button variant="ghost" size="icon-sm" aria-label="Remove condition" onClick={() => ctx.update(node.id, () => null)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Tooltip>
        </div>
      </div>
      {issue ? (
        <p className="mt-1.5 flex items-center gap-1.5 px-0.5 text-xs text-danger">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> {issue}
        </p>
      ) : null}
    </div>
  );
}
