import { z } from 'zod';

export const UuidSchema = z.string().uuid();

export const IsoDateTimeSchema = z.string().datetime({ offset: true }).or(z.string().datetime());

export const TenantSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens');

export const PASSWORD_REQUIREMENTS_HINT =
  'Minimum 8 characters, with at least one lowercase letter (a–z), one number (0–9), and one special character.';

export const ValidEmailSchema = z
  .string()
  .trim()
  .email('Enter a valid email address')
  .max(255, 'Email must be at most 255 characters')
  .regex(
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/,
    'Enter a valid email address with a valid domain (e.g., name@company.com)',
  )
  .refine(
    (value) => {
      const [local, domain] = value.split('@');
      return (
        Boolean(local) &&
        Boolean(domain) &&
        !local!.startsWith('.') &&
        !local!.endsWith('.') &&
        !value.includes('..')
      );
    },
    { message: 'Email address cannot contain leading, trailing, or consecutive dots' },
  );

export const StrongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter (a–z)')
  .regex(/[0-9]/, 'Password must contain at least one number (0–9)')
  .regex(/[^A-Za-z0-9\s]/, 'Password must contain at least one special character');

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export function createPaginatedResponseSchema<TItem extends z.ZodTypeAny>(itemSchema: TItem) {
  return z.object({
    items: z.array(itemSchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  });
}

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().min(1).optional(),
    details: z.record(z.unknown()).optional(),
  }),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
