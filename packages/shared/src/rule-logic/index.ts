import jsonLogicImport from 'json-logic-js';
import type { AdditionalOperation, RulesLogic } from 'json-logic-js';
import { Severity } from '../enums/index.js';

const jsonLogic =
  (jsonLogicImport as unknown as { default?: typeof jsonLogicImport }).default ?? jsonLogicImport;

const MAX_REGEX_PATTERN_LENGTH = 256;
const DEFAULT_MAX_DEPTH = 20;

/**
 * Register a safe deterministic regex operator (`matches`) shared by server and offline PWA.
 * Usage: `{ "matches": [{ "var": "cnic" }, "^\\d{5}-\\d{7}-\\d$"] }`
 */
let customOpsRegistered = false;
function ensureCustomOperations(): void {
  if (customOpsRegistered) {
    return;
  }
  jsonLogic.add_operation('matches', (value: unknown, pattern: unknown): boolean => {
    if (typeof value !== 'string' || typeof pattern !== 'string') {
      return false;
    }
    if (pattern.length === 0 || pattern.length > MAX_REGEX_PATTERN_LENGTH) {
      return false;
    }
    try {
      const regex = new RegExp(pattern);
      return regex.test(value);
    } catch {
      return false;
    }
  });
  customOpsRegistered = true;
}

ensureCustomOperations();

/**
 * Standard JSON-Logic operators permitted in SynapRule compliance rules (excludes `log`).
 */
export const ALLOWED_JSON_LOGIC_OPERATORS: ReadonlySet<string> = new Set([
  'var',
  'missing',
  'missing_some',
  'if',
  '==',
  '===',
  '!=',
  '!==',
  '!',
  '!!',
  'or',
  'and',
  '>',
  '>=',
  '<',
  '<=',
  'max',
  'min',
  '+',
  '-',
  '*',
  '/',
  '%',
  'map',
  'filter',
  'reduce',
  'all',
  'none',
  'some',
  'merge',
  'in',
  'cat',
  'substr',
  'matches',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type SynapRuleAdditionalOps = AdditionalOperation | { matches: [unknown, string] };
export type JsonLogicRule = RulesLogic<AdditionalOperation>;

export interface JsonLogicValidationOptions {
  maxDepth?: number;
  allowedOperators?: ReadonlySet<string>;
}

export interface JsonLogicValidationResult {
  valid: boolean;
  errors: string[];
}

export class JsonLogicValidationError extends Error {
  public readonly errors: string[];

  constructor(errors: string[]) {
    super(`Invalid JSON-Logic expression: ${errors.join('; ')}`);
    this.name = 'JsonLogicValidationError';
    this.errors = errors;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateNode(
  node: unknown,
  path: string,
  depth: number,
  maxDepth: number,
  allowedOperators: ReadonlySet<string>,
  errors: string[],
): void {
  if (depth > maxDepth) {
    errors.push(`${path}: maximum rule nesting depth (${maxDepth}) exceeded`);
    return;
  }

  if (node === null || typeof node === 'boolean' || typeof node === 'string') {
    return;
  }

  if (typeof node === 'number') {
    if (!Number.isFinite(node)) {
      errors.push(`${path}: numeric literal must be finite`);
    }
    return;
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      validateNode(node[i], `${path}[${i}]`, depth + 1, maxDepth, allowedOperators, errors);
    }
    return;
  }

  if (!isPlainObject(node)) {
    errors.push(`${path}: unsupported value type (${typeof node})`);
    return;
  }

  const keys = Object.keys(node);
  if (keys.length !== 1) {
    errors.push(
      `${path}: JSON-Logic operation object must have exactly 1 key (found ${keys.length})`,
    );
    return;
  }

  const operator = keys[0];
  if (operator === undefined || FORBIDDEN_KEYS.has(operator)) {
    errors.push(`${path}: forbidden key "${String(operator)}"`);
    return;
  }

  if (!allowedOperators.has(operator)) {
    errors.push(`${path}: unsupported operator "${operator}"`);
    return;
  }

  const args = node[operator];

  if (operator === 'matches') {
    if (!Array.isArray(args) || args.length !== 2 || typeof args[1] !== 'string') {
      errors.push(`${path}.matches: requires [valueExpr, regexPatternString]`);
      return;
    }
    if (args[1].length === 0 || args[1].length > MAX_REGEX_PATTERN_LENGTH) {
      errors.push(
        `${path}.matches: regex pattern length must be between 1 and ${MAX_REGEX_PATTERN_LENGTH}`,
      );
      return;
    }
    try {
      new RegExp(args[1]);
    } catch {
      errors.push(`${path}.matches: invalid regular expression`);
      return;
    }
  }

  if (operator === 'if') {
    if (!Array.isArray(args) || args.length < 3 || args.length % 2 === 0) {
      errors.push(`${path}.if: requires an odd-length array with at least 3 arguments`);
      return;
    }
  }

  validateNode(args, `${path}.${operator}`, depth + 1, maxDepth, allowedOperators, errors);
}

/**
 * Validates that an unknown value is a well-formed, safe JSON-Logic expression.
 */
export function validateJsonLogic(
  logic: unknown,
  options: JsonLogicValidationOptions = {},
): JsonLogicValidationResult {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const allowedOperators = options.allowedOperators ?? ALLOWED_JSON_LOGIC_OPERATORS;
  const errors: string[] = [];

  validateNode(logic, '$', 0, maxDepth, allowedOperators, errors);

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Evaluates a validated JSON-Logic expression against a data object.
 */
export function evaluateJsonLogic<TResult = unknown>(
  logic: JsonLogicRule,
  data: Record<string, unknown> = {},
): TResult {
  ensureCustomOperations();
  const validation = validateJsonLogic(logic);
  if (!validation.valid) {
    throw new JsonLogicValidationError(validation.errors);
  }
  return jsonLogic.apply(logic, data) as TResult;
}

/**
 * Evaluates a JSON-Logic rule condition and coerces the outcome using JSON-Logic truthiness.
 */
export function evaluateRuleCondition(
  logic: JsonLogicRule,
  data: Record<string, unknown> = {},
): boolean {
  return jsonLogic.truthy(evaluateJsonLogic(logic, data));
}

function collectReferencedFields(node: unknown, fields: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectReferencedFields(item, fields);
    }
    return;
  }

  if (!isPlainObject(node)) {
    return;
  }

  const keys = Object.keys(node);
  if (keys.length !== 1) {
    return;
  }

  const op = keys[0];
  if (op === undefined) {
    return;
  }
  const arg = node[op];

  if (op === 'var') {
    const varTarget = Array.isArray(arg) ? arg[0] : arg;
    if (typeof varTarget === 'string' && varTarget.length > 0) {
      fields.add(varTarget);
    } else {
      collectReferencedFields(varTarget, fields);
    }
    return;
  }

  if (op === 'missing') {
    if (typeof arg === 'string' && arg.length > 0) {
      fields.add(arg);
    } else if (Array.isArray(arg)) {
      for (const item of arg) {
        if (typeof item === 'string' && item.length > 0) {
          fields.add(item);
        } else {
          collectReferencedFields(item, fields);
        }
      }
    }
    return;
  }

  if (op === 'missing_some' && Array.isArray(arg) && arg.length >= 2) {
    collectReferencedFields(arg[0], fields);
    const candidates = arg[1];
    if (Array.isArray(candidates)) {
      for (const item of candidates) {
        if (typeof item === 'string' && item.length > 0) {
          fields.add(item);
        } else {
          collectReferencedFields(item, fields);
        }
      }
    } else {
      collectReferencedFields(candidates, fields);
    }
    return;
  }

  collectReferencedFields(arg, fields);
}

/**
 * Extracts unique input field paths referenced by `var`, `missing`, and `missing_some`.
 */
export function getReferencedFields(logic: JsonLogicRule): string[] {
  const fields = new Set<string>();
  collectReferencedFields(logic, fields);
  return Array.from(fields);
}

export interface EvaluatableRule {
  ruleId: string;
  ruleVersionId: string;
  name: string;
  logic: JsonLogicRule;
  severity: Severity;
  message: string;
  nonOverridable: boolean;
  citedClauseIds: string[];
}

export interface RuleTriggeredFlag {
  ruleId: string;
  ruleVersionId: string;
  ruleName: string;
  severity: Severity;
  message: string;
  nonOverridable: boolean;
  citedClauseIds: string[];
  referencedFields: string[];
}

export interface RuleBatchEvaluationResult {
  evaluatedCount: number;
  triggeredFlags: RuleTriggeredFlag[];
  passedRuleIds: string[];
  hasBlockingFlag: boolean;
}

/**
 * Evaluates a batch of active compliance rules against a submission's field payload.
 * A rule evaluating to truthy raises a compliance flag.
 */
export function evaluateRulesBatch(
  rules: ReadonlyArray<EvaluatableRule>,
  data: Record<string, unknown>,
): RuleBatchEvaluationResult {
  const triggeredFlags: RuleTriggeredFlag[] = [];
  const passedRuleIds: string[] = [];

  for (const rule of rules) {
    const matched = evaluateRuleCondition(rule.logic, data);
    if (matched) {
      triggeredFlags.push({
        ruleId: rule.ruleId,
        ruleVersionId: rule.ruleVersionId,
        ruleName: rule.name,
        severity: rule.severity,
        message: rule.message,
        nonOverridable: rule.nonOverridable,
        citedClauseIds: [...rule.citedClauseIds],
        referencedFields: getReferencedFields(rule.logic),
      });
    } else {
      passedRuleIds.push(rule.ruleId);
    }
  }

  return {
    evaluatedCount: rules.length,
    triggeredFlags,
    passedRuleIds,
    hasBlockingFlag: triggeredFlags.some((flag) => flag.nonOverridable),
  };
}
