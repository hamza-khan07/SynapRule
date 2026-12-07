import { describe, expect, it } from 'vitest';
import {
  JsonLogicValidationError,
  Severity,
  evaluateJsonLogic,
  evaluateRuleCondition,
  evaluateRulesBatch,
  getReferencedFields,
  validateJsonLogic,
  type EvaluatableRule,
  type JsonLogicRule,
} from '../src/index.js';

describe('json-logic-js wrapper', () => {
  it('validates and evaluates an AML threshold rule (UC-07 example)', () => {
    const rule: JsonLogicRule = {
      and: [
        { '==': [{ var: 'transactionType' }, 'CASH_DEPOSIT'] },
        { '>': [{ var: 'amountPkr' }, 2_000_000] },
        { '!': { var: 'sourceOfFundsDocId' } },
      ],
    };

    expect(validateJsonLogic(rule)).toEqual({ valid: true, errors: [] });
    expect(
      evaluateRuleCondition(rule, {
        transactionType: 'CASH_DEPOSIT',
        amountPkr: 2_500_000,
        sourceOfFundsDocId: null,
      }),
    ).toBe(true);
    expect(
      evaluateRuleCondition(rule, {
        transactionType: 'CASH_DEPOSIT',
        amountPkr: 2_500_000,
        sourceOfFundsDocId: 'doc-123',
      }),
    ).toBe(false);
  });

  it('supports the custom deterministic regex operator `matches`', () => {
    const cnicRule: JsonLogicRule = {
      '!': {
        matches: [{ var: 'cnic' }, '^\\d{5}-\\d{7}-\\d$'],
      },
    } as unknown as JsonLogicRule;

    expect(validateJsonLogic(cnicRule)).toEqual({ valid: true, errors: [] });
    expect(evaluateRuleCondition(cnicRule, { cnic: '35202-1234567-1' })).toBe(false);
    expect(evaluateRuleCondition(cnicRule, { cnic: '3520212345671' })).toBe(true);
  });

  it('rejects unsupported operators, multi-key objects, non-finite numbers, and excessive depth', () => {
    expect(validateJsonLogic({ log: [{ var: 'x' }] }).valid).toBe(false);
    expect(validateJsonLogic({ '==': [1, 1], and: [true] }).valid).toBe(false);
    expect(validateJsonLogic({ '+': [1, Number.NaN] }).valid).toBe(false);
    expect(validateJsonLogic({ if: [true, 'yes'] }).valid).toBe(false);
    expect(validateJsonLogic({ matches: [{ var: 'x' }, '['] }).valid).toBe(false);

    const deepRule = { '!': { '!': { '!': true } } };
    expect(validateJsonLogic(deepRule, { maxDepth: 2 }).valid).toBe(false);

    expect(() =>
      evaluateJsonLogic({ unknown_op: [1, 2] } as unknown as JsonLogicRule, {}),
    ).toThrowError(JsonLogicValidationError);
  });

  it('extracts unique referenced fields from var, missing, and missing_some', () => {
    const rule: JsonLogicRule = {
      or: [
        { '>': [{ var: 'amountPkr' }, 1000] },
        { missing: ['cnic', 'address'] },
        { missing_some: [1, ['passportNo', 'cnic']] },
      ],
    };

    expect(getReferencedFields(rule)).toEqual(['amountPkr', 'cnic', 'address', 'passportNo']);
    expect(getReferencedFields(true)).toEqual([]);
  });

  it('evaluates a batch of active rules and separates triggered flags from passed rules', () => {
    const rules: EvaluatableRule[] = [
      {
        ruleId: '11111111-1111-4111-8111-111111111111',
        ruleVersionId: '22222222-2222-4222-8222-222222222222',
        name: 'High Cash Deposit SoF',
        logic: { '>': [{ var: 'amountPkr' }, 2_000_000] },
        severity: Severity.HIGH,
        message: 'Source of funds document is required above PKR 2,000,000.',
        nonOverridable: true,
        citedClauseIds: ['33333333-3333-4333-8333-333333333333'],
      },
      {
        ruleId: '44444444-4444-4444-8444-444444444444',
        ruleVersionId: '55555555-5555-4555-8555-555555555555',
        name: 'Missing Customer Email',
        logic: { missing: ['email'] },
        severity: Severity.LOW,
        message: 'Customer email is recommended.',
        nonOverridable: false,
        citedClauseIds: ['66666666-6666-4666-8666-666666666666'],
      },
    ];

    const outcome = evaluateRulesBatch(rules, {
      amountPkr: 3_000_000,
      email: 'ali@example.com',
    });

    expect(outcome.evaluatedCount).toBe(2);
    expect(outcome.hasBlockingFlag).toBe(true);
    expect(outcome.passedRuleIds).toEqual(['44444444-4444-4444-8444-444444444444']);
    expect(outcome.triggeredFlags).toHaveLength(1);
    expect(outcome.triggeredFlags[0]).toMatchObject({
      ruleId: '11111111-1111-4111-8111-111111111111',
      severity: Severity.HIGH,
      nonOverridable: true,
      referencedFields: ['amountPkr'],
    });
  });
});
