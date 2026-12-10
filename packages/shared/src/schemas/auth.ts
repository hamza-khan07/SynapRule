import { z } from 'zod';
import { Language, LanguageSchema, RoleNameSchema } from '../enums/index.js';
import { IsoDateTimeSchema, TenantSlugSchema, UuidSchema } from './common.js';

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  tenantSlug: TenantSlugSchema,
  email: z.string().email(),
  fullName: z.string().min(1),
  role: RoleNameSchema,
  teamId: UuidSchema.nullable(),
  language: LanguageSchema,
  tokenVersion: z.number().int().min(0),
});
export type AuthUserDto = z.infer<typeof AuthUserDtoSchema>;

export const LoginResponseSchema = z.object({
  user: AuthUserDtoSchema,
  expiresAt: IsoDateTimeSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const CreateUserRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
  role: RoleNameSchema,
  teamId: UuidSchema.nullable().optional(),
  tenantId: UuidSchema.optional(),
  language: LanguageSchema.default(Language.EN),
});
export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;

export const UpdateUserRoleRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  role: RoleNameSchema.optional(),
  teamId: UuidSchema.nullable().optional(),
  isActive: z.boolean().optional(),
  language: LanguageSchema.optional(),
});
export type UpdateUserRoleRequest = z.infer<typeof UpdateUserRoleRequestSchema>;

export const UpdateUserRequestSchema = UpdateUserRoleRequestSchema.refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one field must be provided for update' },
);
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;

export const UpdateMyPreferencesRequestSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().email().max(255).optional(),
    language: LanguageSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided for update',
  });
export type UpdateMyPreferencesRequest = z.infer<typeof UpdateMyPreferencesRequestSchema>;

export const TeamDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  name: z.string().min(1),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type TeamDto = z.infer<typeof TeamDtoSchema>;

export const UserDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  tenantName: z.string().min(1).optional(),
  email: z.string().email(),
  fullName: z.string().min(1),
  role: RoleNameSchema,
  teamId: UuidSchema.nullable(),
  language: LanguageSchema,
  isActive: z.boolean(),
  lockedUntil: IsoDateTimeSchema.nullable(),
  lastLoginAt: IsoDateTimeSchema.nullable().optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type UserDto = z.infer<typeof UserDtoSchema>;
