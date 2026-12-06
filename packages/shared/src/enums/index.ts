import { z } from 'zod';

/**
 * Platform and tenant-scoped user roles (SRDS Table 2.1 & Table 3.12).
 */
export const RoleName = {
  PLATFORM_SUPER_ADMIN: 'PLATFORM_SUPER_ADMIN',
  TENANT_ADMIN: 'TENANT_ADMIN',
  COMPLIANCE_OFFICER: 'COMPLIANCE_OFFICER',
  FRONTLINE_AGENT: 'FRONTLINE_AGENT',
  MANAGER: 'MANAGER',
  AUDITOR: 'AUDITOR',
  INTEGRATION_DEVELOPER: 'INTEGRATION_DEVELOPER',
} as const;
export type RoleName = (typeof RoleName)[keyof typeof RoleName];
export const RoleNameSchema = z.nativeEnum(RoleName);

/**
 * Tenant lifecycle status (SRDS FR-3.1).
 */
export const TenantStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type TenantStatus = (typeof TenantStatus)[keyof typeof TenantStatus];
export const TenantStatusSchema = z.nativeEnum(TenantStatus);

/**
 * Supported sector templates for Policy Packs and tenants (SRDS Section 1.4 & FR-3.3).
 */
export const SectorType = {
  BANKING: 'BANKING',
  LEGAL: 'LEGAL',
  EDUCATION: 'EDUCATION',
  HEALTHCARE: 'HEALTHCARE',
  GENERAL: 'GENERAL',
} as const;
export type SectorType = (typeof SectorType)[keyof typeof SectorType];
export const SectorTypeSchema = z.nativeEnum(SectorType);

/**
 * Policy document ingestion and publication statuses (SRDS FR-1.8, UC-05, UC-06).
 */
export const DocumentStatus = {
  UPLOADED: 'UPLOADED',
  SCANNING: 'SCANNING',
  PARSING: 'PARSING',
  INDEXED: 'INDEXED',
  PUBLISHED: 'PUBLISHED',
  QUARANTINED: 'QUARANTINED',
  FAILED: 'FAILED',
} as const;
export type DocumentStatus = (typeof DocumentStatus)[keyof typeof DocumentStatus];
export const DocumentStatusSchema = z.nativeEnum(DocumentStatus);

/**
 * Policy document category (SRDS FR-1.1).
 */
export const DocumentType = {
  POLICY: 'POLICY',
  SOP: 'SOP',
  REGULATION: 'REGULATION',
  CIRCULAR: 'CIRCULAR',
  DISCLOSURE_SCRIPT: 'DISCLOSURE_SCRIPT',
  GUIDELINE: 'GUIDELINE',
} as const;
export type DocumentType = (typeof DocumentType)[keyof typeof DocumentType];
export const DocumentTypeSchema = z.nativeEnum(DocumentType);

/**
 * Supported policy document file formats (SRDS FR-1.1).
 */
export const DocumentFormat = {
  PDF: 'PDF',
  DOCX: 'DOCX',
} as const;
export type DocumentFormat = (typeof DocumentFormat)[keyof typeof DocumentFormat];
export const DocumentFormatSchema = z.nativeEnum(DocumentFormat);

/**
 * Semantic policy diff change classifications (SRDS FR-1.6 & Table 5.8).
 */
export const PolicyChangeType = {
  COSMETIC: 'COSMETIC',
  CLARIFYING: 'CLARIFYING',
  MATERIAL: 'MATERIAL',
} as const;
export type PolicyChangeType = (typeof PolicyChangeType)[keyof typeof PolicyChangeType];
export const PolicyChangeTypeSchema = z.nativeEnum(PolicyChangeType);

/**
 * Compliance rule version lifecycle statuses (SRDS FR-3.7, UC-07, UC-08).
 */
export const RuleStatus = {
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  SUPERSEDED: 'SUPERSEDED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type RuleStatus = (typeof RuleStatus)[keyof typeof RuleStatus];
export const RuleStatusSchema = z.nativeEnum(RuleStatus);

/**
 * Compliance flag and alert severities (SRDS Section 3.3.1, FR-7.5, Algorithm 5).
 */
export const Severity = {
  INFO: 'INFO',
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type Severity = (typeof Severity)[keyof typeof Severity];
export const SeveritySchema = z.nativeEnum(Severity);

/** Alias for `Severity` when referring specifically to compliance flags. */
export const FlagSeverity = Severity;
export type FlagSeverity = Severity;
export const FlagSeveritySchema = SeveritySchema;

/**
 * Submission lifecycle states (SRDS Table 5.5).
 */
export const SubmissionStatus = {
  DRAFT: 'DRAFT',
  LOCALLY_CHECKED: 'LOCALLY_CHECKED',
  PENDING_SYNC: 'PENDING_SYNC',
  SUBMITTED: 'SUBMITTED',
  ANALYSING: 'ANALYSING',
  COMPLIANT: 'COMPLIANT',
  FLAGGED: 'FLAGGED',
  OVERRIDDEN: 'OVERRIDDEN',
  ESCALATED: 'ESCALATED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  FINALISED: 'FINALISED',
} as const;
export type SubmissionStatus = (typeof SubmissionStatus)[keyof typeof SubmissionStatus];
export const SubmissionStatusSchema = z.nativeEnum(SubmissionStatus);

/**
 * Coaching check evaluation result statuses (SRDS Algorithm 1).
 */
export const CheckStatus = {
  COMPLIANT: 'COMPLIANT',
  FLAGGED: 'FLAGGED',
  ABSTAINED: 'ABSTAINED',
  ERROR: 'ERROR',
} as const;
export type CheckStatus = (typeof CheckStatus)[keyof typeof CheckStatus];
export const CheckStatusSchema = z.nativeEnum(CheckStatus);

/**
 * Individual compliance flag statuses (SRDS UC-11 & Algorithm 5).
 */
export const FlagStatus = {
  OPEN: 'OPEN',
  RESOLVED: 'RESOLVED',
  OVERRIDDEN: 'OVERRIDDEN',
  ESCALATED: 'ESCALATED',
  OVERRIDDEN_AND_REJECTED: 'OVERRIDDEN_AND_REJECTED',
} as const;
export type FlagStatus = (typeof FlagStatus)[keyof typeof FlagStatus];
export const FlagStatusSchema = z.nativeEnum(FlagStatus);

/**
 * Escalation case lifecycle statuses (SRDS UC-14 & Algorithm 8).
 */
export const CaseStatus = {
  OPEN: 'OPEN',
  ASSIGNED: 'ASSIGNED',
  AWAITING_INFO: 'AWAITING_INFO',
  ESCALATED_L2: 'ESCALATED_L2',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
} as const;
export type CaseStatus = (typeof CaseStatus)[keyof typeof CaseStatus];
export const CaseStatusSchema = z.nativeEnum(CaseStatus);

/**
 * Human compliance reviewer verdict decisions (SRDS FR-7.7 & Table 5.5).
 */
export const VerdictDecision = {
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  RETURN: 'RETURN',
} as const;
export type VerdictDecision = (typeof VerdictDecision)[keyof typeof VerdictDecision];
export const VerdictDecisionSchema = z.nativeEnum(VerdictDecision);

/**
 * Reviewer feedback label for continuous evaluation (SRDS FR-7.8 & UC-14).
 */
export const FeedbackLabel = {
  AI_CORRECT: 'AI_CORRECT',
  AI_WRONG: 'AI_WRONG',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
} as const;
export type FeedbackLabel = (typeof FeedbackLabel)[keyof typeof FeedbackLabel];
export const FeedbackLabelSchema = z.nativeEnum(FeedbackLabel);

/**
 * Supported user interface and coaching languages (SRDS FR-C.4, FR-1.5, FR-5.4).
 */
export const Language = {
  EN: 'en',
  UR: 'ur',
  ROMAN_URDU: 'roman_urdu',
} as const;
export type Language = (typeof Language)[keyof typeof Language];
export const LanguageSchema = z.nativeEnum(Language);

/**
 * Tiered AI routing tiers (SRDS FR-4.1, Table 5.7, Algorithm 1).
 */
export const ModelTier = {
  RULES: 'RULES',
  CACHE: 'CACHE',
  LOCAL: 'LOCAL',
  SMALL: 'SMALL',
  LARGE: 'LARGE',
} as const;
export type ModelTier = (typeof ModelTier)[keyof typeof ModelTier];
export const ModelTierSchema = z.nativeEnum(ModelTier);

/**
 * Supported LLM provider adapters inside AIGovernance (SRDS ADR-002 & Table 3.15).
 */
export const LlmProviderType = {
  CLOUD: 'CLOUD',
  OLLAMA: 'OLLAMA',
} as const;
export type LlmProviderType = (typeof LlmProviderType)[keyof typeof LlmProviderType];
export const LlmProviderTypeSchema = z.nativeEnum(LlmProviderType);

/**
 * Append-only audit ledger event types (SRDS FR-C.7, FR-7.1, Table 5.5, Algorithm 8).
 */
export const LedgerEventType = {
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  LOGOUT: 'LOGOUT',
  TENANT_CREATED: 'TENANT_CREATED',
  TENANT_SUSPENDED: 'TENANT_SUSPENDED',
  TENANT_REACTIVATED: 'TENANT_REACTIVATED',
  USER_CREATED: 'USER_CREATED',
  USER_ROLE_CHANGED: 'USER_ROLE_CHANGED',
  USER_DEACTIVATED: 'USER_DEACTIVATED',
  SETTINGS_CHANGED: 'SETTINGS_CHANGED',
  POLICY_UPLOADED: 'POLICY_UPLOADED',
  POLICY_INDEXED: 'POLICY_INDEXED',
  POLICY_QUARANTINED: 'POLICY_QUARANTINED',
  POLICY_FAILED: 'POLICY_FAILED',
  POLICY_PUBLISHED: 'POLICY_PUBLISHED',
  RULE_CREATED: 'RULE_CREATED',
  RULE_ACTIVATED: 'RULE_ACTIVATED',
  RULE_ROLLED_BACK: 'RULE_ROLLED_BACK',
  CHECK_RESULT: 'CHECK_RESULT',
  OVERRIDE: 'OVERRIDE',
  ESCALATION_CREATED: 'ESCALATION_CREATED',
  SLA_ESCALATED: 'SLA_ESCALATED',
  VERDICT: 'VERDICT',
  SUBMITTED: 'SUBMITTED',
  LEDGER_VERIFIED: 'LEDGER_VERIFIED',
  LEDGER_TAMPER_DETECTED: 'LEDGER_TAMPER_DETECTED',
} as const;
export type LedgerEventType = (typeof LedgerEventType)[keyof typeof LedgerEventType];
export const LedgerEventTypeSchema = z.nativeEnum(LedgerEventType);
