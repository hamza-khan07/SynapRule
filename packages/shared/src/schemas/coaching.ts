import { z } from 'zod';
import {
  CheckStatusSchema,
  FlagStatusSchema,
  Language,
  LanguageSchema,
  ModelTierSchema,
  SeveritySchema,
  SubmissionStatusSchema,
} from '../enums/index.js';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const SubmitCoachingCheckRequestSchema = z.object({
  taskType: z.string().trim().min(1).max(80),
  policyPackId: UuidSchema.optional(),
  fields: z.record(z.unknown()),
  language: LanguageSchema.default(Language.EN),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});
export type SubmitCoachingCheckRequest = z.infer<typeof SubmitCoachingCheckRequestSchema>;

export const CitationDtoSchema = z.object({
  clauseId: UuidSchema,
  documentTitle: z.string().min(1),
  sectionNo: z.string().nullable(),
  excerpt: z.string().min(1),
  similarityScore: z.number().min(0).max(1),
});
export type CitationDto = z.infer<typeof CitationDtoSchema>;

export const FlagDtoSchema = z.object({
  id: UuidSchema,
  ruleId: UuidSchema.nullable(),
  fieldName: z.string().nullable(),
  severity: SeveritySchema,
  status: FlagStatusSchema,
  reason: z.string().min(1),
  nonOverridable: z.boolean(),
  confidence: z.number().min(0).max(1),
  citations: z.array(CitationDtoSchema),
});
export type FlagDto = z.infer<typeof FlagDtoSchema>;

export const CoachingCheckResponseSchema = z.object({
  submissionId: UuidSchema,
  checkId: UuidSchema,
  submissionStatus: SubmissionStatusSchema,
  checkStatus: CheckStatusSchema,
  tierUsed: ModelTierSchema,
  confidence: z.number().min(0).max(1),
  abstained: z.boolean(),
  advisoryNotice: z.string().min(1),
  flags: z.array(FlagDtoSchema),
  suggestions: z.array(z.string()),
  createdAt: IsoDateTimeSchema,
});
export type CoachingCheckResponse = z.infer<typeof CoachingCheckResponseSchema>;

export const CoachingCheckSummaryDtoSchema = z.object({
  checkId: UuidSchema,
  submissionId: UuidSchema,
  taskType: z.string().min(1),
  submissionStatus: SubmissionStatusSchema,
  checkStatus: CheckStatusSchema,
  tierUsed: ModelTierSchema,
  confidence: z.number().min(0).max(1),
  abstained: z.boolean(),
  flagCount: z.number().int().nonnegative(),
  createdAt: IsoDateTimeSchema,
});
export type CoachingCheckSummaryDto = z.infer<typeof CoachingCheckSummaryDtoSchema>;

export const AskPolicyRequestSchema = z.object({
  question: z.string().trim().min(2).max(2000),
  policyPackId: UuidSchema.optional(),
  language: LanguageSchema.default(Language.EN),
  conversationId: UuidSchema.optional(),
});
export type AskPolicyRequest = z.infer<typeof AskPolicyRequestSchema>;

export const AskPolicyResponseSchema = z.object({
  answer: z.string().min(1),
  declinedOutOfScope: z.boolean(),
  confidence: z.number().min(0).max(1),
  abstained: z.boolean(),
  citations: z.array(CitationDtoSchema),
  followUpSuggestions: z.array(z.string()),
  tierUsed: ModelTierSchema,
  advisoryNotice: z.string().min(1),
});
export type AskPolicyResponse = z.infer<typeof AskPolicyResponseSchema>;
