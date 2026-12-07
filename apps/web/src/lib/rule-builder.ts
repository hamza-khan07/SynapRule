/**
 * Visual rule builder model ⇄ JSON-Logic conversion (FR-3.5).
 *
 * Semantics follow the rule engine: a rule's logic evaluating to truthy RAISES a compliance flag.
 * The visual model covers the common, readable subset of JSON-Logic. Anything outside it
 * (`fromJsonLogic` returns null) is still editable as raw JSON in the Rule Studio.
 */
import type { JsonLogicRule } from '@synaprule/shared';

export type Combinator = 'and' | 'or';
export type ValueType = 'text' | 'number' | 'boolean';
export type Operator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'not_contains'
  | 'is_empty'
  | 'is_present'
  | 'matches';

export interface ConditionNode {
  id: string;
  type: 'condition';
  field: string;
  operator: Operator;
  valueType: ValueType;
  /** Raw editor value. Lists (`in` / `not_in`) are comma-separated. */
  value: string;
}

export interface GroupNode {
  id: string;
  type: 'group';
  combinator: Combinator;
  negated: boolean;
  children: RuleNode[];
}

export type RuleNode = ConditionNode | GroupNode;

export interface OperatorMeta {
  label: string;
  /** Short symbol used in compact summaries. */
  symbol: string;
  needsValue: boolean;
  list?: boolean;
  types: readonly ValueType[];
}

export const OPERATORS: Record<Operator, OperatorMeta> = {
  eq: { label: 'equals', symbol: '=', needsValue: true, types: ['text', 'number', 'boolean'] },
  neq: { label: 'does not equal', symbol: '≠', needsValue: true, types: ['text', 'number', 'boolean'] },
  gt: { label: 'is greater than', symbol: '>', needsValue: true, types: ['number'] },
  gte: { label: 'is at least', symbol: '≥', needsValue: true, types: ['number'] },
  lt: { label: 'is less than', symbol: '<', needsValue: true, types: ['number'] },
  lte: { label: 'is at most', symbol: '≤', needsValue: true, types: ['number'] },
  in: { label: 'is one of', symbol: 'in', needsValue: true, list: true, types: ['text', 'number'] },
  not_in: { label: 'is not one of', symbol: 'not in', needsValue: true, list: true, types: ['text', 'number'] },
  contains: { label: 'contains', symbol: 'contains', needsValue: true, types: ['text'] },
  not_contains: { label: 'does not contain', symbol: 'lacks', needsValue: true, types: ['text'] },
  is_empty: { label: 'is empty or missing', symbol: 'is empty', needsValue: false, types: ['text', 'number', 'boolean'] },
  is_present: { label: 'is provided', symbol: 'is set', needsValue: false, types: ['text', 'number', 'boolean'] },
  matches: { label: 'matches pattern', symbol: '~', needsValue: true, types: ['text'] },
};

let idCounter = 0;
export function newId(prefix = 'n'): string {
  idCounter += 1;
  return `${prefix}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function createCondition(partial: Partial<Omit<ConditionNode, 'id' | 'type'>> = {}): ConditionNode {
  return { id: newId('c'), type: 'condition', field: '', operator: 'eq', valueType: 'text', value: '', ...partial };
}

export function createGroup(partial: Partial<Omit<GroupNode, 'id' | 'type'>> = {}): GroupNode {
  return { id: newId('g'), type: 'group', combinator: 'and', negated: false, children: [], ...partial };
}

/* ----------------------------------------------------------------------------
 * Builder → JSON-Logic
 * ------------------------------------------------------------------------- */

export interface BuildIssue {
  nodeId: string;
  message: string;
}

function coerce(raw: string, type: ValueType): string | number | boolean {
  const trimmed = raw.trim();
  if (type === 'number') return Number(trimmed);
  if (type === 'boolean') return trimmed === 'true';
  return raw;
}

function conditionIssues(node: ConditionNode): string | null {
  if (!node.field.trim()) return 'Choose a field.';
  if (!/^[A-Za-z_][\w.]*$/.test(node.field.trim())) return 'Field paths use letters, numbers, underscores and dots.';
  const meta = OPERATORS[node.operator];
  if (!meta.needsValue) return null;
  if (node.valueType === 'boolean') return node.value === 'true' || node.value === 'false' ? null : 'Choose true or false.';
  if (meta.list) {
    const parts = node.value.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return 'Enter at least one value, separated by commas.';
    if (node.valueType === 'number' && parts.some((p) => !Number.isFinite(Number(p)))) return 'Every list value must be a number.';
    return null;
  }
  if (node.value.trim() === '') return 'Enter a value.';
  if (node.valueType === 'number' && !Number.isFinite(Number(node.value.trim()))) return 'Enter a valid number.';
  if (node.operator === 'matches') {
    if (node.value.length > 256) return 'Patterns can be at most 256 characters.';
    try {
      new RegExp(node.value);
    } catch {
      return 'This is not a valid regular expression.';
    }
  }
  return null;
}

/** Validates the tree and returns every problem keyed by node id. */
export function validateTree(root: GroupNode): BuildIssue[] {
  const issues: BuildIssue[] = [];
  const visit = (node: RuleNode) => {
    if (node.type === 'group') {
      if (node.children.length === 0) issues.push({ nodeId: node.id, message: 'Add at least one condition to this group.' });
      node.children.forEach(visit);
    } else {
      const message = conditionIssues(node);
      if (message) issues.push({ nodeId: node.id, message });
    }
  };
  visit(root);
  return issues;
}

function conditionToLogic(node: ConditionNode): JsonLogicRule {
  const v = { var: node.field.trim() };
  const value = coerce(node.value, node.valueType);
  const list = () =>
    node.value
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => coerce(p, node.valueType));
  switch (node.operator) {
    case 'eq':
      return { '==': [v, value] } as JsonLogicRule;
    case 'neq':
      return { '!=': [v, value] } as JsonLogicRule;
    case 'gt':
      return { '>': [v, value] } as JsonLogicRule;
    case 'gte':
      return { '>=': [v, value] } as JsonLogicRule;
    case 'lt':
      return { '<': [v, value] } as JsonLogicRule;
    case 'lte':
      return { '<=': [v, value] } as JsonLogicRule;
    case 'in':
      return { in: [v, list()] } as unknown as JsonLogicRule;
    case 'not_in':
      return { '!': [{ in: [v, list()] }] } as unknown as JsonLogicRule;
    case 'contains':
      return { in: [String(node.value), v] } as unknown as JsonLogicRule;
    case 'not_contains':
      return { '!': [{ in: [String(node.value), v] }] } as unknown as JsonLogicRule;
    case 'is_empty':
      return { '!': [v] } as JsonLogicRule;
    case 'is_present':
      return { '!!': [v] } as JsonLogicRule;
    case 'matches':
      return { matches: [v, String(node.value)] } as unknown as JsonLogicRule;
  }
}

export function toJsonLogic(node: RuleNode): JsonLogicRule {
  if (node.type === 'condition') return conditionToLogic(node);
  const inner = { [node.combinator]: node.children.map(toJsonLogic) } as unknown as JsonLogicRule;
  return node.negated ? ({ '!': [inner] } as JsonLogicRule) : inner;
}

/* ----------------------------------------------------------------------------
 * JSON-Logic → Builder (best effort; null when not representable)
 * ------------------------------------------------------------------------- */

type Json = unknown;

function isObj(value: Json): value is Record<string, Json> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function singleOp(value: Json): [string, Json] | null {
  if (!isObj(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1) return null;
  const key = keys[0] as string;
  return [key, value[key]];
}

function varName(value: Json): string | null {
  const op = singleOp(value);
  if (!op || op[0] !== 'var') return null;
  const arg = Array.isArray(op[1]) ? (op[1].length === 1 ? op[1][0] : null) : op[1];
  return typeof arg === 'string' && arg.length > 0 ? arg : null;
}

function literalType(value: Json): ValueType | null {
  if (typeof value === 'number' && Number.isFinite(value)) return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return 'text';
  return null;
}

function unary(arg: Json): Json {
  return Array.isArray(arg) && arg.length === 1 ? arg[0] : arg;
}

const COMPARE: Record<string, Operator> = {
  '==': 'eq',
  '===': 'eq',
  '!=': 'neq',
  '!==': 'neq',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte',
};

function parseCondition(logic: Json): ConditionNode | null {
  const op = singleOp(logic);
  if (!op) return null;
  const [key, arg] = op;

  if (key in COMPARE) {
    if (!Array.isArray(arg) || arg.length !== 2) return null;
    const field = varName(arg[0]);
    const type = literalType(arg[1]);
    if (!field || !type) return null;
    const operator = COMPARE[key] as Operator;
    if (!OPERATORS[operator].types.includes(type)) return null;
    return createCondition({ field, operator, valueType: type, value: String(arg[1]) });
  }

  if (key === 'in' && Array.isArray(arg) && arg.length === 2) {
    const field = varName(arg[0]);
    if (field && Array.isArray(arg[1])) {
      const items = arg[1];
      const type = items.length > 0 ? literalType(items[0]) : 'text';
      if (!type || type === 'boolean' || items.some((i) => literalType(i) !== type)) return null;
      return createCondition({ field, operator: 'in', valueType: type, value: items.map(String).join(', ') });
    }
    const target = varName(arg[1]);
    if (target && typeof arg[0] === 'string') {
      return createCondition({ field: target, operator: 'contains', valueType: 'text', value: arg[0] });
    }
    return null;
  }

  if (key === 'matches' && Array.isArray(arg) && arg.length === 2) {
    const field = varName(arg[0]);
    if (!field || typeof arg[1] !== 'string') return null;
    return createCondition({ field, operator: 'matches', valueType: 'text', value: arg[1] });
  }

  if (key === '!!') {
    const field = varName(unary(arg));
    return field ? createCondition({ field, operator: 'is_present', valueType: 'text', value: '' }) : null;
  }

  if (key === '!') {
    const inner = unary(arg);
    const field = varName(inner);
    if (field) return createCondition({ field, operator: 'is_empty', valueType: 'text', value: '' });
    const parsed = parseCondition(inner);
    if (parsed?.operator === 'in') return { ...parsed, operator: 'not_in' };
    if (parsed?.operator === 'contains') return { ...parsed, operator: 'not_contains' };
    return null;
  }

  return null;
}

function parseNode(logic: Json): RuleNode | null {
  const op = singleOp(logic);
  if (!op) return null;
  const [key, arg] = op;
  if ((key === 'and' || key === 'or') && Array.isArray(arg)) {
    const children: RuleNode[] = [];
    for (const child of arg) {
      const parsed = parseNode(child);
      if (!parsed) return null;
      children.push(parsed);
    }
    return createGroup({ combinator: key, children });
  }
  if (key === '!') {
    const inner = singleOp(unary(arg));
    if (inner && (inner[0] === 'and' || inner[0] === 'or')) {
      const group = parseNode(unary(arg));
      return group && group.type === 'group' ? { ...group, negated: true } : null;
    }
  }
  return parseCondition(logic);
}

/** Converts JSON-Logic into a root group, or null if the logic uses unsupported constructs. */
export function fromJsonLogic(logic: Json): GroupNode | null {
  const node = parseNode(logic);
  if (!node) return null;
  if (node.type === 'group') return node;
  return createGroup({ children: [node] });
}

/* ----------------------------------------------------------------------------
 * Human-readable summary
 * ------------------------------------------------------------------------- */

function formatValue(node: ConditionNode): string {
  if (OPERATORS[node.operator].list) {
    return node.value
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => (node.valueType === 'text' ? `“${p}”` : p))
      .join(', ');
  }
  if (node.valueType === 'text') return `“${node.value}”`;
  return node.value;
}

export function describeNode(node: RuleNode, nested = false): string {
  if (node.type === 'condition') {
    const meta = OPERATORS[node.operator];
    const field = node.field.trim() || 'field';
    return meta.needsValue ? `${field} ${meta.label} ${formatValue(node)}` : `${field} ${meta.label}`;
  }
  if (node.children.length === 0) return '(empty group)';
  const joiner = node.combinator === 'and' ? ' and ' : ' or ';
  const body = node.children.map((child) => describeNode(child, true)).join(joiner);
  const wrapped = nested && node.children.length > 1 ? `(${body})` : body;
  return node.negated ? `not ${node.children.length > 1 && !nested ? `(${body})` : wrapped}` : wrapped;
}

/** Counts conditions in a tree (used for empty-state and summary copy). */
export function countConditions(node: RuleNode): number {
  return node.type === 'condition' ? 1 : node.children.reduce((sum, child) => sum + countConditions(child), 0);
}

/* ----------------------------------------------------------------------------
 * Immutable tree updates
 * ------------------------------------------------------------------------- */

export function updateNode(root: GroupNode, id: string, update: (node: RuleNode) => RuleNode | null): GroupNode {
  const walk = (node: RuleNode): RuleNode | null => {
    if (node.id === id) return update(node);
    if (node.type === 'condition') return node;
    const children: RuleNode[] = [];
    for (const child of node.children) {
      const next = walk(child);
      if (next) children.push(next);
    }
    return { ...node, children };
  };
  const result = walk(root);
  return result && result.type === 'group' ? result : root;
}

export function nodeDepth(root: GroupNode, id: string): number {
  const walk = (node: RuleNode, depth: number): number => {
    if (node.id === id) return depth;
    if (node.type === 'condition') return -1;
    for (const child of node.children) {
      const found = walk(child, depth + 1);
      if (found !== -1) return found;
    }
    return -1;
  };
  return walk(root, 0);
}
