import { z } from 'zod';
import {
  CaseStatusSchema,
  FeedbackLabelSchema,
  FlagStatusSchema,
  LedgerEventTypeSchema,
  SeveritySchema,
  VerdictDecisionSchema,
} from '../enums/index.js';
import { CitationDtoSchema } from './coaching.js';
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

export const EscalationCaseDetailDtoSchema = z.object({
  fieldName: z.string().nullable(),
  flagStatus: FlagStatusSchema,
  reason: z.string().min(1),
  nonOverridable: z.boolean(),
  confidence: z.number().min(0).max(1),
  overrideJustification: z.string().nullable(),
  overriddenByName: z.string().nullable(),
  taskType: z.string().min(1),
  submissionFields: z.record(z.unknown()),
  citations: z.array(CitationDtoSchema),
});
export type EscalationCaseDetailDto = z.infer<typeof EscalationCaseDetailDtoSchema>;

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
  detail: EscalationCaseDetailDtoSchema.optional(),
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

export const LedgerEntriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  beforeSeq: z.coerce.number().int().min(1).optional(),
  eventType: LedgerEventTypeSchema.optional(),
});
export type LedgerEntriesQuery = z.infer<typeof LedgerEntriesQuerySchema>;

export const LedgerEntriesResponseSchema = z.object({
  items: z.array(LedgerEntryDtoSchema),
  totalCount: z.number().int().nonnegative(),
  latestSeq: z.number().int().nonnegative(),
});
export type LedgerEntriesResponse = z.infer<typeof LedgerEntriesResponseSchema>;

export const NotificationDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  userId: UuidSchema,
  severity: SeveritySchema,
  title: z.string().min(1),
  body: z.string().min(1),
  readAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;
