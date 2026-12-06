import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const BooleanFlagSchema = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0' || normalized === '') {
      return false;
    }
  }
  return value;
}, z.boolean());

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().trim().min(1).default('http://localhost:3000'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  COOKIE_SECURE: BooleanFlagSchema.default(false),
  SESSION_INACTIVITY_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
  DATABASE_MIGRATE_URL: z.string().url().optional(),
  REDIS_URL: z.string().trim().min(1).default('redis://localhost:6379'),
  MINIO_ENDPOINT: z.string().url().default('http://localhost:9000'),
  MINIO_ROOT_USER: z.string().min(1).default('minioadmin'),
  MINIO_ROOT_PASSWORD: z.string().min(1).default('changeme_minio'),
  MINIO_BUCKET: z.string().min(1).default('synaprule-artifacts'),
  AI_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  LLM_CLOUD_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  LLM_CLOUD_API_KEY: z.string().optional(),
  LLM_CLOUD_MODEL: z.string().min(1).default('gpt-4o-mini'),
  OLLAMA_BASE_URL: z.string().url().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().min(1).default('llama3.1:8b'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

/**
 * Loads a local `.env` file when present (Node 22+ `process.loadEnvFile`)
 * without failing when configuration comes purely from container env vars.
 */
export function loadLocalEnvFile(envFilePath?: string): void {
  const candidate = envFilePath ?? path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(candidate)) {
    return;
  }
  const loader = (process as unknown as { loadEnvFile?: (filePath?: string) => void }).loadEnvFile;
  if (typeof loader === 'function') {
    loader(candidate);
  }
}

/**
 * Validates raw environment variables against `EnvSchema`.
 * Throws a concise error listing only invalid key names (never secret values).
 */
export function parseEnv(rawEnv: Record<string, string | undefined> = process.env): AppEnv {
  const result = EnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const issueLines = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new Error(`Invalid environment configuration: ${issueLines.join('; ')}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;

/**
 * Returns the cached, validated environment configuration (loading local `.env` once if present).
 */
export function getEnv(): AppEnv {
  if (cachedEnv === null) {
    loadLocalEnvFile();
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
