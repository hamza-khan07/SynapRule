import type { RuleDto } from '@synaprule/shared';

/**
 * The API has no task-form templates yet (docs/ADMIN_CONSOLE.md, gap G-16), so the coaching
 * form is derived from the tenant's active rules: their task types, the fields their
 * JSON-Logic references, and a value type inferred from how each field is compared.
 */
export type TaskFieldKind = 'text' | 'number' | 'boolean' | 'choice';

export interface TaskField {
  name: string;
  kind: TaskFieldKind;
  options?: string[];
}

const RANK: Record<TaskFieldKind, number> = { text: 0, boolean: 1, number: 2, choice: 3 };

function varName(node: unknown): string | null {
  if (node && typeof node === 'object' && !Array.isArray(node) && 'var' in node) {
    const v = (node as { var: unknown }).var;
    if (typeof v === 'string') return v;
    if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  }
  return null;
}

/** Walks a JSON-Logic expression and returns each referenced field with its inferred kind. */
export function inferFieldKinds(logic: unknown): Map<string, TaskField> {
  const fields = new Map<string, TaskField>();

  const note = (name: string, kind: TaskFieldKind, options?: string[]) => {
    const existing = fields.get(name);
    if (!existing || RANK[kind] > RANK[existing.kind]) {
      fields.set(name, { name, kind, ...(options ? { options } : {}) });
    } else if (existing.kind === 'choice' && kind === 'choice' && options) {
      existing.options = Array.from(new Set([...(existing.options ?? []), ...options]));
    }
  };

  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const name = varName(node);
    if (name) {
      note(name, 'text');
      return;
    }
    for (const [op, raw] of Object.entries(node as Record<string, unknown>)) {
      const args = Array.isArray(raw) ? raw : [raw];
      const field = args.map(varName).find((n): n is string => Boolean(n));
      if (field) {
        const other = args.find((a) => varName(a) === null);
        if (op === '!' || op === '!!') note(field, 'boolean');
        else if (op === 'in' && Array.isArray(other)) note(field, 'choice', other.map(String));
        else if (typeof other === 'number') note(field, 'number');
        else if (typeof other === 'boolean') note(field, 'boolean');
        else note(field, 'text');
      }
      visit(args);
    }
  };

  visit(logic);
  return fields;
}

export interface TaskTypeTemplate {
  taskType: string;
  fields: TaskField[];
  ruleCount: number;
}

/** Task types that have at least one active rule, with the union of their fields. */
export function buildTaskTemplates(rules: readonly RuleDto[]): TaskTypeTemplate[] {
  const byType = new Map<string, { fields: Map<string, TaskField>; ruleCount: number }>();
  for (const rule of rules) {
    if (!rule.activeVersion) continue;
    const entry = byType.get(rule.taskType) ?? { fields: new Map<string, TaskField>(), ruleCount: 0 };
    entry.ruleCount += 1;
    for (const field of Array.from(inferFieldKinds(rule.activeVersion.logic).values()) as TaskField[]) {
      const existing = entry.fields.get(field.name);
      if (!existing || RANK[field.kind] > RANK[existing.kind]) entry.fields.set(field.name, field);
    }
    byType.set(rule.taskType, entry);
  }
  return Array.from(byType, ([taskType, { fields, ruleCount }]) => ({
    taskType,
    ruleCount,
    fields: Array.from(fields.values()).sort((a, b) => a.name.localeCompare(b.name)),
  })).sort((a, b) => a.taskType.localeCompare(b.taskType));
}

/** Converts form strings into the typed values the rules compare against. */
export function coerceFieldValue(kind: TaskFieldKind, raw: string): unknown {
  if (kind === 'boolean') return raw === 'true';
  if (kind === 'number') {
    const n = Number(raw);
    return raw.trim() === '' || !Number.isFinite(n) ? undefined : n;
  }
  return raw.trim() === '' ? undefined : raw;
}

/** Sets a dotted path (`customer.age`) on an object, so nested `var` references resolve. */
export function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let cursor: Record<string, unknown> = target;
  parts.forEach((part, i) => {
    if (i === parts.length - 1) {
      cursor[part] = value;
      return;
    }
    const next = cursor[part];
    if (!next || typeof next !== 'object' || Array.isArray(next)) cursor[part] = {};
    cursor = cursor[part] as Record<string, unknown>;
  });
}

export const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

export function humanizeField(name: string): string {
  const last = name.split('.').pop() ?? name;
  const words = last.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
