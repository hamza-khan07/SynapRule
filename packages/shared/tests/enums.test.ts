import { describe, expect, it } from 'vitest';
import {
  CaseStatus,
  CheckStatus,
  DocumentStatus,
  DocumentStatusSchema,
  FlagSeverity,
  FlagSeveritySchema,
  FlagStatus,
  Language,
  LedgerEventType,
  ModelTier,
  PolicyChangeType,
  RoleName,
  RoleNameSchema,
  RuleStatus,
  Severity,
  SeveritySchema,
  SubmissionStatus,
  TenantStatus,
  VerdictDecision,
  VerdictDecisionSchema,
} from '../src/index.js';

describe('shared enums', () => {
  it('defines all SRDS RoleName values and validates with RoleNameSchema', () => {
    expect(Object.values(RoleName)).toEqual([
      'PLATFORM_SUPER_ADMIN',
      'TENANT_ADMIN',
      'COMPLIANCE_OFFICER',
      'FRONTLINE_AGENT',
      'MANAGER',
      'AUDITOR',
      'INTEGRATION_DEVELOPER',
    ]);
    expect(RoleNameSchema.parse('COMPLIANCE_OFFICER')).toBe(RoleName.COMPLIANCE_OFFICER);
    expect(() => RoleNameSchema.parse('ANONYMOUS_ADMIN')).toThrow();
  });

  it('defines all DocumentStatus values matching FR-1.8 and UC-06', () => {
    expect(Object.values(DocumentStatus)).toEqual([
      'UPLOADED',
      'SCANNING',
      'PARSING',
      'INDEXED',
      'PUBLISHED',
      'QUARANTINED',
      'FAILED',
    ]);
    expect(DocumentStatusSchema.parse('QUARANTINED')).toBe(DocumentStatus.QUARANTINED);
    expect(() => DocumentStatusSchema.parse('DELETED')).toThrow();
  });

  it('defines FlagSeverity as an alias of Severity with all five levels', () => {
    expect(FlagSeverity).toBe(Severity);
    expect(FlagSeveritySchema).toBe(SeveritySchema);
    expect(Object.values(Severity)).toEqual(['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    expect(SeveritySchema.parse('CRITICAL')).toBe(Severity.CRITICAL);
  });

  it('defines VerdictDecision values matching FR-7.7', () => {
    expect(Object.values(VerdictDecision)).toEqual(['APPROVE', 'REJECT', 'RETURN']);
    expect(VerdictDecisionSchema.parse('RETURN')).toBe(VerdictDecision.RETURN);
    expect(() => VerdictDecisionSchema.parse('ESCALATE')).toThrow();
  });

  it('exposes supporting lifecycle and governance enums', () => {
    expect(TenantStatus.ACTIVE).toBe('ACTIVE');
    expect(RuleStatus.ACTIVE).toBe('ACTIVE');
    expect(PolicyChangeType.MATERIAL).toBe('MATERIAL');
    expect(SubmissionStatus.FINALISED).toBe('FINALISED');
    expect(CheckStatus.ABSTAINED).toBe('ABSTAINED');
    expect(FlagStatus.OVERRIDDEN_AND_REJECTED).toBe('OVERRIDDEN_AND_REJECTED');
    expect(CaseStatus.ESCALATED_L2).toBe('ESCALATED_L2');
    expect(Language.ROMAN_URDU).toBe('roman_urdu');
    expect(ModelTier.RULES).toBe('RULES');
    expect(LedgerEventType.SLA_ESCALATED).toBe('SLA_ESCALATED');
  });
});
