import { describe, expect, it } from 'vitest';
import {
  AnalyticsKpiResponseSchema,
  AskPolicyRequestSchema,
  CreateRuleRequestSchema,
  CreateTenantRequestSchema,
  CreateUserRequestSchema,
  Language,
  LoginRequestSchema,
  OverrideFlagRequestSchema,
  Severity,
  SubmitCoachingCheckRequestSchema,
  SubmitVerdictRequestSchema,
  UpdateAiGovernanceSettingsRequestSchema,
  UpdateMyPreferencesRequestSchema,
  VerdictDecision,
  VerifyLedgerQuerySchema,
  createPaginatedResponseSchema,
} from '../src/index.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

describe('shared Zod DTO schemas', () => {
  it('validates LoginRequestSchema and trims email', () => {
    const parsed = LoginRequestSchema.parse({
      email: '  agent@bank.example.com ',
      password: 'ChangeMe!123',
    });
    expect(parsed.email).toBe('agent@bank.example.com');
    expect(() => LoginRequestSchema.parse({ email: 'not-an-email', password: 'x' })).toThrow();
    expect(() => LoginRequestSchema.parse({ email: 'agent@domain', password: 'x' })).toThrow();
    expect(() => LoginRequestSchema.parse({ email: 'agent..one@bank.com', password: 'x' })).toThrow();
  });

  it('enforces valid email and strong password rules (min 8, lowercase, number, special char) on registration', () => {
    const okUser = CreateUserRequestSchema.parse({
      email: 'new.user@demobank.synaprule.local',
      fullName: 'New User',
      password: 'valid1!user',
      role: 'FRONTLINE_AGENT',
    });
    expect(okUser.email).toBe('new.user@demobank.synaprule.local');

    // Invalid emails rejected
    for (const badEmail of ['bad', 'user@domain', 'a@b.c', '.lead@bank.com', 'a..b@bank.com']) {
      expect(() =>
        CreateUserRequestSchema.parse({
          email: badEmail,
          fullName: 'New User',
          password: 'Valid1!Password',
          role: 'FRONTLINE_AGENT',
        }),
      ).toThrow();
    }

    // Weak passwords rejected: <8 chars, no lowercase, no number, no special char
    for (const weakPwd of ['short1!', 'NOLOWER1!', 'NoNumber!', 'NoSpecial1', '        ']) {
      expect(() =>
        CreateUserRequestSchema.parse({
          email: 'user@demobank.com',
          fullName: 'New User',
          password: weakPwd,
          role: 'FRONTLINE_AGENT',
        }),
      ).toThrow();
    }

    expect(() =>
      UpdateMyPreferencesRequestSchema.parse({ email: 'invalid@domain' }),
    ).toThrow();
  });

  it('validates CreateTenantRequestSchema and enforces slug/domain constraints', () => {
    const parsed = CreateTenantRequestSchema.parse({
      name: 'Crescent Bank',
      slug: 'crescent-bank',
      domain: 'crescentbank.pk',
      adminEmail: 'admin@crescentbank.pk',
      adminName: 'Ayesha Khan',
      adminPassword: 'StrongPassword!1',
    });
    expect(parsed.sector).toBe('BANKING');
    expect(parsed.confidenceThreshold).toBe(0.7);

    expect(() =>
      CreateTenantRequestSchema.parse({
        name: 'Bad Tenant',
        slug: 'Bad_Slug',
        domain: 'invalid',
        adminEmail: 'admin@bad.pk',
        adminName: 'Admin',
        adminPassword: 'StrongPassword!1',
      }),
    ).toThrow();
  });

  it('enforces monthly >= daily budget in UpdateAiGovernanceSettingsRequestSchema', () => {
    expect(() =>
      UpdateAiGovernanceSettingsRequestSchema.parse({
        budgetDaily: 20,
        budgetMonthly: 10,
        confidenceThreshold: 0.75,
        dataSovereign: false,
      }),
    ).toThrow(/budgetMonthly/);
  });

  it('requires valid JSON-Logic and at least one linked clause in CreateRuleRequestSchema', () => {
    const parsed = CreateRuleRequestSchema.parse({
      policyPackId: UUID_1,
      name: 'AML Cash Deposit',
      taskType: 'account_opening',
      severity: Severity.HIGH,
      message: 'Verify source of funds.',
      logic: { '>': [{ var: 'amountPkr' }, 2_000_000] },
      citedClauseIds: [UUID_2],
    });
    expect(parsed.nonOverridable).toBe(false);

    expect(() =>
      CreateRuleRequestSchema.parse({
        policyPackId: UUID_1,
        name: 'Unlinked Rule',
        taskType: 'account_opening',
        severity: Severity.LOW,
        message: 'No clause linked.',
        logic: { '>': [{ var: 'amountPkr' }, 10] },
        citedClauseIds: [],
      }),
    ).toThrow();

    expect(() =>
      CreateRuleRequestSchema.parse({
        policyPackId: UUID_1,
        name: 'Bad Logic',
        taskType: 'account_opening',
        severity: Severity.LOW,
        message: 'Bad logic.',
        logic: { log: ['forbidden'] },
        citedClauseIds: [UUID_2],
      }),
    ).toThrow();
  });

  it('validates coaching, override, verdict, ledger verification, and analytics DTOs', () => {
    const checkReq = SubmitCoachingCheckRequestSchema.parse({
      taskType: 'cash_deposit',
      fields: { amountPkr: 500_000 },
    });
    expect(checkReq.language).toBe(Language.EN);

    const askReq = AskPolicyRequestSchema.parse({
      question: 'Kya CNIC zaroori hai?',
      language: Language.ROMAN_URDU,
    });
    expect(askReq.language).toBe(Language.ROMAN_URDU);

    expect(() =>
      OverrideFlagRequestSchema.parse({ flagId: UUID_1, justification: 'too short' }),
    ).toThrow();

    const verdict = SubmitVerdictRequestSchema.parse({
      decision: VerdictDecision.APPROVE,
      reason: 'Customer provided verified tax return.',
    });
    expect(verdict.decision).toBe(VerdictDecision.APPROVE);

    expect(() => VerifyLedgerQuerySchema.parse({ fromSeq: 10, toSeq: 5 })).toThrow(/toSeq/);

    const kpiSchema = createPaginatedResponseSchema(AnalyticsKpiResponseSchema);
    const page = kpiSchema.parse({
      items: [
        {
          adherencePercentage: 94.5,
          totalChecks: 200,
          flaggedChecks: 11,
          overrideRatio: 0.18,
          costPerResolutionUsd: 0.004,
          violationsByClause: [],
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
    });
    expect(page.items[0]?.adherencePercentage).toBe(94.5);
  });
});
