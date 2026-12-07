import type { ZodType, ZodTypeDef } from 'zod';
import { ApiClientError } from './api-client';

export type FieldErrors<K extends string = string> = Partial<Record<K, string>>;

/**
 * Validates `input` with a shared `@synaprule/shared` Zod schema so the client enforces
 * exactly the constraints the API enforces. Returns parsed data or per-field messages.
 */
export function validateWith<TOut, K extends string = string>(
  schema: ZodType<TOut, ZodTypeDef, unknown>,
  input: unknown,
  messages: Partial<Record<K, string>> = {},
): { ok: true; data: TOut } | { ok: false; errors: FieldErrors<K> } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  const errors: FieldErrors<K> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'form') as K;
    if (!errors[key]) errors[key] = messages[key] ?? sentence(issue.message);
  }
  return { ok: false, errors };
}

/** Maps API validation issues (`details.issues[].path`) back onto form fields. */
export function apiFieldErrors<K extends string>(error: unknown): FieldErrors<K> {
  if (!(error instanceof ApiClientError)) return {};
  const issues = (error.details as { issues?: Array<{ path?: string; message?: string }> } | undefined)?.issues;
  const errors: FieldErrors<K> = {};
  for (const issue of issues ?? []) {
    const key = (issue.path ?? '').split('.')[0] as K;
    if (key && issue.message && !errors[key]) errors[key] = sentence(issue.message);
  }
  return errors;
}

function sentence(message: string): string {
  const trimmed = message.trim();
  if (!trimmed) return 'This value is not valid.';
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
}

/** Strong random temporary password using Web Crypto (for one-time admin onboarding). */
export function generateTemporaryPassword(length = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** Reads a one-shot query flag (e.g. `?create=1`) and strips it from the URL. */
export function consumeQueryFlag(name: string): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const value = url.searchParams.get(name);
  if (value !== null) {
    url.searchParams.delete(name);
    window.history.replaceState(null, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
  return value;
}
