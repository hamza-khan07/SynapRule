import { Prisma, PrismaClient } from '@prisma/client';
import { UuidSchema } from '@synaprule/shared';
import { BadRequestError } from '../errors/app-error.js';

export type TenantTransactionClient = Prisma.TransactionClient;

const SAFE_PG_IDENTIFIER_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function assertValidTenantId(tenantId: string): string {
  const parsed = UuidSchema.safeParse(tenantId);
  if (!parsed.success) {
    throw new BadRequestError('Invalid tenantId UUID for database tenant context');
  }
  return parsed.data;
}

function assertSafePgIdentifier(identifier: string): string {
  if (!SAFE_PG_IDENTIFIER_RE.test(identifier)) {
    throw new BadRequestError('Invalid PostgreSQL role identifier');
  }
  return identifier;
}

export interface CreatePrismaClientOptions {
  databaseUrl?: string;
}

/**
 * Creates a base `PrismaClient` instance (defaults to `process.env.DATABASE_URL`).
 */
export function createPrismaClient(options: CreatePrismaClientOptions = {}): PrismaClient {
  if (options.databaseUrl !== undefined) {
    return new PrismaClient({
      datasources: {
        db: { url: options.databaseUrl },
      },
    });
  }
  return new PrismaClient();
}

export interface TenantDbOptions {
  /** Optional PostgreSQL role to switch to via `SET LOCAL ROLE` inside each transaction. */
  localRole?: string;
}

/**
 * Executes a multi-step callback inside a PostgreSQL transaction after setting
 * transaction-local `app.current_tenant` (`set_config(..., true)`) for FORCE RLS.
 */
export async function withTenantTransaction<TResult>(
  prisma: PrismaClient,
  tenantId: string,
  fn: (tx: TenantTransactionClient) => Promise<TResult>,
  options: TenantDbOptions = {},
): Promise<TResult> {
  const validTenantId = assertValidTenantId(tenantId);
  const safeRole =
    options.localRole !== undefined ? assertSafePgIdentifier(options.localRole) : undefined;

  return prisma.$transaction(async (tx) => {
    if (safeRole !== undefined) {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE "${safeRole}"`);
    }
    await tx.$executeRaw`SELECT set_config('app.current_tenant', ${validTenantId}, true)`;
    return fn(tx);
  });
}

/**
 * Returns a tenant-scoped Prisma client extension that wraps every model operation
 * in a transaction calling `set_config('app.current_tenant', tenantId, true)` first (ADR-003).
 */
export function createTenantPrismaClient(
  basePrisma: PrismaClient,
  tenantId: string,
  options: TenantDbOptions = {},
) {
  const validTenantId = assertValidTenantId(tenantId);
  const safeRole =
    options.localRole !== undefined ? assertSafePgIdentifier(options.localRole) : undefined;

  return basePrisma.$extends({
    name: 'synaprule-tenant-rls',
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const ops: Prisma.PrismaPromise<unknown>[] = [];
          if (safeRole !== undefined) {
            ops.push(basePrisma.$executeRawUnsafe(`SET LOCAL ROLE "${safeRole}"`));
          }
          ops.push(
            basePrisma.$executeRaw`SELECT set_config('app.current_tenant', ${validTenantId}, true)`,
          );
          ops.push(query(args) as Prisma.PrismaPromise<unknown>);

          const results = await basePrisma.$transaction(ops);
          return results[results.length - 1];
        },
      },
    },
  });
}

export type TenantPrismaClient = ReturnType<typeof createTenantPrismaClient>;
