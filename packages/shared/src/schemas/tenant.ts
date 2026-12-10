import { z } from 'zod';
import { SectorType, SectorTypeSchema, TenantStatusSchema } from '../enums/index.js';
import {
  IsoDateTimeSchema,
  StrongPasswordSchema,
  TenantSlugSchema,
  UuidSchema,
  ValidEmailSchema,
} from './common.js';

export const CreateTenantRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: TenantSlugSchema,
  domain: z
    .string()
    .trim()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Invalid domain format'),
  sector: SectorTypeSchema.default(SectorType.BANKING),
  budgetDaily: z.number().nonnegative().default(5),
  budgetMonthly: z.number().nonnegative().default(100),
  confidenceThreshold: z.number().min(0).max(1).default(0.7),
  dataSovereign: z.boolean().default(false),
  adminEmail: ValidEmailSchema,
  adminName: z.string().trim().min(2).max(120),
  adminPassword: StrongPasswordSchema,
});
export type CreateTenantRequest = z.infer<typeof CreateTenantRequestSchema>;

export const UpdateTenantStatusRequestSchema = z.object({
  status: TenantStatusSchema,
  reason: z.string().trim().min(3).max(500).optional(),
});
export type UpdateTenantStatusRequest = z.infer<typeof UpdateTenantStatusRequestSchema>;

export const TenantDtoSchema = z.object({
  id: UuidSchema,
  name: z.string().min(1),
  slug: TenantSlugSchema,
  domain: z.string().min(1),
  sector: SectorTypeSchema,
  status: TenantStatusSchema,
  confidenceThreshold: z.number().min(0).max(1),
  budgetDaily: z.number().nonnegative(),
  budgetMonthly: z.number().nonnegative(),
  dataSovereign: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type TenantDto = z.infer<typeof TenantDtoSchema>;
