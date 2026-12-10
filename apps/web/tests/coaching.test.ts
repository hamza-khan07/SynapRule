import { describe, expect, it } from 'vitest';
import { StrongPasswordSchema, type RuleDto, type RuleVersionDto } from '@synaprule/shared';
import { generateTemporaryPassword } from '../src/lib/form';
import { isLanguage, translate } from '../src/lib/i18n';
import { buildTaskTemplates, coerceFieldValue, inferFieldKinds, setPath } from '../src/lib/task-fields';

const ID = '00000000-0000-4000-8000-000000000001';

function version(logic: RuleVersionDto['logic'], status: RuleVersionDto['status'] = 'ACTIVE'): RuleVersionDto {
  return {
    id: ID,
    tenantId: ID,
    ruleId: ID,
    versionNumber: 1,
    status,
    severity: 'HIGH',
    nonOverridable: false,
    message: 'Synthetic rule message',
    logic,
    citedClauseIds: [],
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

function rule(taskType: string, logic: RuleVersionDto['logic'], active = true): RuleDto {
  const v = version(logic, active ? 'ACTIVE' : 'DRAFT');
  return {
    id: ID,
    tenantId: ID,
    policyPackId: ID,
    name: 'Synthetic rule',
    description: null,
    taskType,
    activeVersion: active ? v : null,
    latestVersion: v,
    createdAt: v.createdAt,
    updatedAt: v.createdAt,
  };
}

describe('inferFieldKinds', () => {
  it('infers number, boolean, choice and text fields from JSON-Logic comparisons', () => {
    const fields = inferFieldKinds({
      and: [
        { '>': [{ var: 'amount' }, 50000] },
        { '!': [{ var: 'apr_disclosed' }] },
        { in: [{ var: 'product' }, ['personal_loan', 'auto_loan']] },
        { '==': [{ var: 'customer.segment' }, 'retail'] },
      ],
    });
    expect(fields.get('amount')?.kind).toBe('number');
    expect(fields.get('apr_disclosed')?.kind).toBe('boolean');
    expect(fields.get('product')).toEqual({ name: 'product', kind: 'choice', options: ['personal_loan', 'auto_loan'] });
    expect(fields.get('customer.segment')?.kind).toBe('text');
  });

  it('keeps the most specific kind when a field is compared more than once', () => {
    const fields = inferFieldKinds({ or: [{ '!!': [{ var: 'amount' }] }, { '<': [{ var: 'amount' }, 10] }] });
    expect(fields.get('amount')?.kind).toBe('number');
  });
});

describe('buildTaskTemplates', () => {
  it('groups active rules by task type and ignores drafts', () => {
    const templates = buildTaskTemplates([
      rule('loan_call', { '>': [{ var: 'amount' }, 1] }),
      rule('loan_call', { '!': [{ var: 'consent' }] }),
      rule('cash_deposit', { '==': [{ var: 'source' }, 'unknown'] }, false),
    ]);
    expect(templates).toHaveLength(1);
    expect(templates[0]?.taskType).toBe('loan_call');
    expect(templates[0]?.ruleCount).toBe(2);
    expect(templates[0]?.fields.map((f) => f.name)).toEqual(['amount', 'consent']);
  });
});

describe('field values', () => {
  it('coerces form strings into typed values', () => {
    expect(coerceFieldValue('number', '2500.5')).toBe(2500.5);
    expect(coerceFieldValue('number', '')).toBeUndefined();
    expect(coerceFieldValue('boolean', 'true')).toBe(true);
    expect(coerceFieldValue('boolean', 'false')).toBe(false);
    expect(coerceFieldValue('text', '  ')).toBeUndefined();
  });

  it('writes dotted paths as nested objects', () => {
    const target: Record<string, unknown> = {};
    setPath(target, 'customer.address.city', 'Lahore');
    setPath(target, 'amount', 10);
    expect(target).toEqual({ customer: { address: { city: 'Lahore' } }, amount: 10 });
  });
});

describe('translate', () => {
  it('returns each language and interpolates variables', () => {
    expect(translate('en', 'agent.greeting', { name: 'Sana' })).toBe('Hello, Sana');
    expect(translate('ur', 'agent.greeting', { name: 'Sana' })).toContain('Sana');
    expect(translate('roman_urdu', 'submit.run')).toBe('Compliance check chalayein');
  });

  it('recognises supported language codes only', () => {
    expect(isLanguage('ur')).toBe(true);
    expect(isLanguage('roman_urdu')).toBe(true);
    expect(isLanguage('fr')).toBe(false);
  });

  it('translates shell, login, settings, overview, and admin headings in Urdu and Roman Urdu', () => {
    expect(translate('ur', 'nav.overview')).toBe('جائزہ');
    expect(translate('ur', 'nav.settings')).toBe('ترتیبات');
    expect(translate('ur', 'login.submit')).toBe('سائن ان');
    expect(translate('ur', 'settings.save')).toBe('تبدیلیاں محفوظ کریں');
    expect(translate('ur', 'overview.greeting.morning', { name: 'زین' })).toBe('صبح بخیر، زین');

    expect(translate('roman_urdu', 'nav.overview')).toBe('Jaiza');
    expect(translate('roman_urdu', 'nav.policy-packs')).toBe('Policies');
    expect(translate('roman_urdu', 'login.submit')).toBe('Sign in karein');
    expect(translate('roman_urdu', 'settings.save')).toBe('Tabdeelian save karein');
    expect(translate('roman_urdu', 'overview.greeting.morning', { name: 'Zain' })).toBe('Subah bakhair, Zain');
  });

  it('generates temporary passwords that always satisfy StrongPasswordSchema', () => {
    for (let i = 0; i < 10; i += 1) {
      expect(() => StrongPasswordSchema.parse(generateTemporaryPassword())).not.toThrow();
    }
  });
});
