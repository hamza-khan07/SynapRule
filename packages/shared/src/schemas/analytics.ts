import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const AnalyticsKpiQuerySchema = z.object({
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
  teamId: UuidSchema.optional(),
});
export type AnalyticsKpiQuery = z.infer<typeof AnalyticsKpiQuerySchema>;

export const ClauseViolationCountDtoSchema = z.object({
  clauseId: UuidSchema,
  sectionNo: z.string().nullable(),
  heading: z.string().nullable(),
  violationCount: z.number().int().nonnegative(),
});
export type ClauseViolationCountDto = z.infer<typeof ClauseViolationCountDtoSchema>;

export const AnalyticsKpiResponseSchema = z.object({
  adherencePercentage: z.number().min(0).max(100),
  totalChecks: z.number().int().nonnegative(),
  flaggedChecks: z.number().int().nonnegative(),
  overrideRatio: z.number().min(0).max(1),
  costPerResolutionUsd: z.number().nonnegative(),
  violationsByClause: z.array(ClauseViolationCountDtoSchema),
});
export type AnalyticsKpiResponse = z.infer<typeof AnalyticsKpiResponseSchema>;
