import { describe, expect, it } from 'vitest';
import { evaluateRuleCondition, validateJsonLogic, type JsonLogicRule } from '@synaprule/shared';
import {
  createCondition,
  createGroup,
  describeNode,
  fromJsonLogic,
  toJsonLogic,
  validateTree,
  type GroupNode,
} from '../src/lib/rule-builder';
import { diffLines } from '../src/lib/diff';

function sampleTree(): GroupNode {
  return createGroup({
    combinator: 'and',
    children: [
      createCondition({ field: 'transaction.amount', operator: 'gt', valueType: 'number', value: '10000' }),
      createGroup({
        combinator: 'or',
        children: [
          createCondition({ field: 'customer.kycStatus', operator: 'neq', valueType: 'text', value: 'VERIFIED' }),
          createCondition({ field: 'customer.country', operator: 'in', valueType: 'text', value: 'IR, KP' }),
          createCondition({ field: 'cnic', operator: 'is_empty', valueType: 'text', value: '' }),
        ],
      }),
    ],
  });
}

describe('rule builder ⇄ JSON-Logic', () => {
  it('produces JSON-Logic that passes the shared validator and evaluates as a flag condition', () => {
    const logic = toJsonLogic(sampleTree());
    expect(validateJsonLogic(logic).valid).toBe(true);
    expect(logic).toEqual({
      and: [
        { '>': [{ var: 'transaction.amount' }, 10000] },
        {
          or: [
            { '!=': [{ var: 'customer.kycStatus' }, 'VERIFIED'] },
            { in: [{ var: 'customer.country' }, ['IR', 'KP']] },
            { '!': [{ var: 'cnic' }] },
          ],
        },
      ],
    });

    const flagged = { transaction: { amount: 25_000 }, customer: { kycStatus: 'VERIFIED', country: 'PK' }, cnic: '' };
    const clean = { transaction: { amount: 25_000 }, customer: { kycStatus: 'VERIFIED', country: 'PK' }, cnic: '35202-1234567-1' };
    expect(evaluateRuleCondition(logic, flagged)).toBe(true);
    expect(evaluateRuleCondition(logic, clean)).toBe(false);
  });

  it('round-trips builder output back into an equivalent tree', () => {
    const logic = toJsonLogic(sampleTree());
    const parsed = fromJsonLogic(logic);
    expect(parsed).not.toBeNull();
    expect(toJsonLogic(parsed as GroupNode)).toEqual(logic);
  });

  it('parses negated groups, contains, regex matches and strict equality', () => {
    const logic = {
      '!': [
        {
          or: [
            { in: ['urgent', { var: 'notes' }] },
            { matches: [{ var: 'iban' }, '^PK\\d{2}'] },
            { '===': [{ var: 'approved' }, true] },
          ],
        },
      ],
    };
    const parsed = fromJsonLogic(logic);
    expect(parsed?.negated).toBe(true);
    expect(parsed?.children.map((c) => (c.type === 'condition' ? c.operator : 'group'))).toEqual([
      'contains',
      'matches',
      'eq',
    ]);
  });

  it('wraps a single comparison in a root AND group', () => {
    const parsed = fromJsonLogic({ '>=': [{ var: 'risk' }, 7] });
    expect(parsed?.combinator).toBe('and');
    expect(parsed?.children).toHaveLength(1);
  });

  it('returns null for logic the visual builder cannot represent', () => {
    expect(fromJsonLogic({ if: [{ var: 'a' }, 1, 2] })).toBeNull();
    expect(fromJsonLogic({ '>': [{ '+': [{ var: 'a' }, 1] }, 3] })).toBeNull();
    expect(fromJsonLogic({ missing: ['a'] })).toBeNull();
  });

  it('reports incomplete conditions and empty groups', () => {
    const tree = createGroup({
      children: [
        createCondition({ field: '', operator: 'eq', value: 'x' }),
        createCondition({ field: 'amount', operator: 'gt', valueType: 'number', value: 'ten' }),
        createGroup({ children: [] }),
        createCondition({ field: 'iban', operator: 'matches', value: '([' }),
      ],
    });
    const messages = validateTree(tree).map((i) => i.message);
    expect(messages).toEqual([
      'Choose a field.',
      'Enter a valid number.',
      'Add at least one condition to this group.',
      'This is not a valid regular expression.',
    ]);
  });

  it('describes a rule in plain language', () => {
    expect(describeNode(sampleTree())).toBe(
      'transaction.amount is greater than 10000 and (customer.kycStatus does not equal “VERIFIED” or customer.country is one of “IR”, “KP” or cnic is empty or missing)',
    );
  });

  it('keeps builder output safe for the shared evaluator with empty data', () => {
    const logic = toJsonLogic(sampleTree()) as JsonLogicRule;
    expect(() => evaluateRuleCondition(logic, {})).not.toThrow();
  });
});

describe('diffLines', () => {
  it('marks added and removed lines', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
  });
});
