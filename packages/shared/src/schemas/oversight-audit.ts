import { z } from 'zod';
import {
  CaseStatusSchema,
  FeedbackLabelSchema,
  FlagStatusSchema,
  LedgerEventTypeSchema,
  SeveritySchema,
  VerdictDecisionSchema,
} from '../enums/index.js';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const OverrideFlagRequestSchema = z.object({
  flagId: UuidSchema,
  justification: z.string().trim().min(10).max(2000),
});
export type OverrideFlagRequest = z.infer<typeof OverrideFlagRequestSchema>;

export const OverrideFlagResponseSchema = z.object({
  flagId: UuidSchema,
  status: FlagStatusSchema,
  escalated: z.boolean(),
  escalationCaseId: UuidSchema.nullable(),
  slaDueAt: IsoDateTimeSchema.nullable(),
});
export type OverrideFlagResponse = z.infer<typeof OverrideFlagResponseSchema>;

export const SubmitVerdictRequestSchema = z.object({
  decision: VerdictDecisionSchema,
  reason: z.string().trim().min(5).max(2000),
  feedbackLabel: FeedbackLabelSchema.optional(),
});
export type SubmitVerdictRequest = z.infer<typeof SubmitVerdictRequestSchema>;

export const VerdictDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  caseId: UuidSchema,
  reviewerId: UuidSchema,
  decision: VerdictDecisionSchema,
  reason: z.string().min(1),
  feedbackLabel: FeedbackLabelSchema.nullable(),
  signedAt: IsoDateTimeSchema,
});
export type VerdictDto = z.infer<typeof VerdictDtoSchema>;

export const EscalationCaseDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  flagId: UuidSchema,
  submissionId: UuidSchema,
  severity: SeveritySchema,
  status: CaseStatusSchema,
  level: z.number().int().min(1),
  assigneeId: UuidSchema.nullable(),
  slaDueAt: IsoDateTimeSchema,
  verdict: VerdictDtoSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type EscalationCaseDto = z.infer<typeof EscalationCaseDtoSchema>;

export const LedgerEntryDtoSchema = z.object({
  tenantId: UuidSchema,
  seq: z.number().int().min(1),
  actorUserId: UuidSchema.nullable(),
  eventType: LedgerEventTypeSchema,
  payload: z.record(z.unknown()),
  payloadHash: z.string().length(64),
  prevHash: z.string().length(64),
  hash: z.string().length(64),
  createdAt: IsoDateTimeSchema,
});
export type LedgerEntryDto = z.infer<typeof LedgerEntryDtoSchema>;

export const VerifyLedgerQuerySchema = z
  .object({
    fromSeq: z.coerce.number().int().min(1).default(1),
    toSeq: z.coerce.number().int().min(1).optional(),
  })
  .refine((data) => data.toSeq === undefined || data.toSeq >= data.fromSeq, {
    message: 'toSeq must be greater than or equal to fromSeq',
    path: ['toSeq'],
  });
export type VerifyLedgerQuery = z.infer<typeof VerifyLedgerQuerySchema>;

export const VerifyLedgerResponseSchema = z.object({
  intact: z.boolean(),
  entriesChecked: z.number().int().nonnegative(),
  checkpointsChecked: z.number().int().nonnegative(),
  firstBrokenSeq: z.number().int().min(1).nullable(),
  brokenCheckpointSeq: z.number().int().min(1).nullable(),
  verifiedAt: IsoDateTimeSchema,
});
export type VerifyLedgerResponse = z.infer<typeof VerifyLedgerResponseSchema>;
