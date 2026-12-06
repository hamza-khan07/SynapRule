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
  language: LanguageSchema.default(Language.EN),
});
export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;

export const UpdateUserRoleRequestSchema = z.object({
  role: RoleNameSchema.optional(),
  teamId: UuidSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateUserRoleRequest = z.infer<typeof UpdateUserRoleRequestSchema>;

export const UserDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  email: z.string().email(),
  fullName: z.string().min(1),
  role: RoleNameSchema,
  teamId: UuidSchema.nullable(),
  language: LanguageSchema,
  isActive: z.boolean(),
  lockedUntil: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type UserDto = z.infer<typeof UserDtoSchema>;
