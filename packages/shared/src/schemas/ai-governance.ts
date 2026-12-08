import { z } from 'zod';
import { LlmProviderType, LlmProviderTypeSchema, ModelTierSchema } from '../enums/index.js';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const UpdateAiGovernanceSettingsRequestSchema = z
  .object({
    budgetDaily: z.number().nonnegative().max(10_000),
    budgetMonthly: z.number().nonnegative().max(100_000),
    confidenceThreshold: z.number().min(0.1).max(0.99),
    dataSovereign: z.boolean(),
    providerOrder: z
      .array(LlmProviderTypeSchema)
      .min(1)
      .max(2)
      .default([LlmProviderType.OLLAMA, LlmProviderType.CLOUD]),
  })
  .refine((data) => data.budgetMonthly >= data.budgetDaily, {
    message: 'budgetMonthly must be greater than or equal to budgetDaily',
    path: ['budgetMonthly'],
  });
export type UpdateAiGovernanceSettingsRequest = z.infer<
  typeof UpdateAiGovernanceSettingsRequestSchema
>;

export const AiGovernanceSettingsDtoSchema = z.object({
  tenantId: UuidSchema,
  budgetDaily: z.number().nonnegative(),
  budgetMonthly: z.number().nonnegative(),
  spentToday: z.number().nonnegative(),
  spentMonth: z.number().nonnegative(),
  confidenceThreshold: z.number().min(0).max(1),
  dataSovereign: z.boolean(),
  providerOrder: z.array(LlmProviderTypeSchema),
  updatedAt: IsoDateTimeSchema,
});
export type AiGovernanceSettingsDto = z.infer<typeof AiGovernanceSettingsDtoSchema>;

export const AiUsageLogDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  modelTier: ModelTierSchema,
  provider: LlmProviderTypeSchema.nullable(),
  modelName: z.string().min(1),
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  createdAt: IsoDateTimeSchema,
});
export type AiUsageLogDto = z.infer<typeof AiUsageLogDtoSchema>;

export const DailySpendPointDtoSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  costUsd: z.number().nonnegative(),
  requests: z.number().int().nonnegative(),
});
export type DailySpendPointDto = z.infer<typeof DailySpendPointDtoSchema>;

export const AiGovernanceUsageResponseSchema = z.object({
  tenantId: UuidSchema,
  days: z.number().int().min(1).max(90),
  totalUsd: z.number().nonnegative(),
  series: z.array(DailySpendPointDtoSchema),
});
export type AiGovernanceUsageResponse = z.infer<typeof AiGovernanceUsageResponseSchema>;
