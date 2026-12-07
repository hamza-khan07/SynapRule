import { z } from 'zod';
import { Language, LanguageSchema, RuleStatusSchema, SeveritySchema } from '../enums/index.js';
import { type JsonLogicRule, validateJsonLogic } from '../rule-logic/index.js';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const JsonLogicExpressionSchema: z.ZodType<JsonLogicRule, z.ZodTypeDef, unknown> = z
  .unknown()
  .superRefine((value, ctx) => {
    const result = validateJsonLogic(value);
    if (!result.valid) {
      for (const message of result.errors) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message,
        });
      }
    }
  })
  .transform((value) => value as JsonLogicRule);

export const CreateRuleRequestSchema = z.object({
  policyPackId: UuidSchema,
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  taskType: z.string().trim().min(1).max(80),
  severity: SeveritySchema,
  nonOverridable: z.boolean().default(false),
  message: z.string().trim().min(3).max(500),
  logic: JsonLogicExpressionSchema,
  citedClauseIds: z.array(UuidSchema).min(1, 'At least one policy clause must be linked'),
});
export type CreateRuleRequest = z.infer<typeof CreateRuleRequestSchema>;

export const CompileNaturalLanguageRuleRequestSchema = z.object({
  policyPackId: UuidSchema,
  naturalLanguageText: z.string().trim().min(5).max(1500),
  language: LanguageSchema.default(Language.EN),
  taskType: z.string().trim().min(1).max(80),
});
export type CompileNaturalLanguageRuleRequest = z.infer<
  typeof CompileNaturalLanguageRuleRequestSchema
>;

export const CompileNaturalLanguageRuleResponseSchema = z.object({
  logic: JsonLogicExpressionSchema,
  referencedFields: z.array(z.string()),
  suggestedSeverity: SeveritySchema,
  explanation: z.string().min(1),
  valid: z.boolean(),
});
export type CompileNaturalLanguageRuleResponse = z.infer<
  typeof CompileNaturalLanguageRuleResponseSchema
>;

export const RuleVersionDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  ruleId: UuidSchema,
  versionNumber: z.number().int().min(1),
  status: RuleStatusSchema,
  severity: SeveritySchema,
  nonOverridable: z.boolean(),
  message: z.string().min(1),
  logic: JsonLogicExpressionSchema,
  citedClauseIds: z.array(UuidSchema),
  createdAt: IsoDateTimeSchema,
});
export type RuleVersionDto = z.infer<typeof RuleVersionDtoSchema>;

export const RuleDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  policyPackId: UuidSchema,
  name: z.string().min(1),
  description: z.string().nullable(),
  taskType: z.string().min(1),
  activeVersion: RuleVersionDtoSchema.nullable(),
  latestVersion: RuleVersionDtoSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type RuleDto = z.infer<typeof RuleDtoSchema>;

export const RollbackRuleRequestSchema = z.object({
  targetVersionId: UuidSchema,
  reason: z.string().trim().min(3).max(500).optional(),
});
export type RollbackRuleRequest = z.infer<typeof RollbackRuleRequestSchema>;
