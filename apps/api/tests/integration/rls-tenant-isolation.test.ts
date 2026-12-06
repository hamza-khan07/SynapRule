import crypto from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadLocalEnvFile, parseEnv } from '../../src/config/env.js';
import {
  createPrismaClient,
  createTenantPrismaClient,
  withTenantTransaction,
} from '../../src/shared/db/prisma.js';

describe('PostgreSQL FORCE ROW LEVEL SECURITY tenant isolation', () => {
  loadLocalEnvFile(path.resolve(process.cwd(), '.env'));
  const env = parseEnv(process.env);

  const migratorPrisma = createPrismaClient({
    databaseUrl: env.DATABASE_MIGRATE_URL ?? env.DATABASE_URL,
  });
  const runtimePrisma = createPrismaClient({
    databaseUrl: env.DATABASE_URL,
  });

  const runSuffix = crypto.randomUUID().slice(0, 8);
  const tenantAId = crypto.randomUUID();
  const tenantBId = crypto.randomUUID();
  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const packAId = crypto.randomUUID();
  const packBId = crypto.randomUUID();
  let createdRoleId: string | null = null;
  let localRoleToEnforce: string | undefined;

  beforeAll(async () => {
    const [roleInfo] = await runtimePrisma.$queryRaw<Array<{ rolbypassrls: boolean }>>`
      SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user
    `;
    if (roleInfo?.rolbypassrls) {
      await migratorPrisma.$executeRawUnsafe('GRANT app_user TO CURRENT_USER');
      localRoleToEnforce = 'app_user';
    }

    let role = await migratorPrisma.role.findUnique({
      where: { name: 'FRONTLINE_AGENT' },
    });
    if (!role) {
      role = await migratorPrisma.role.create({
        data: {
          name: 'FRONTLINE_AGENT',
          description: 'Synthetic RLS test role',
        },
      });
      createdRoleId = role.id;
    }

    await migratorPrisma.tenant.createMany({
      data: [
        {
          id: tenantAId,
          name: `RLS Tenant A ${runSuffix}`,
          slug: `rls-tenant-a-${runSuffix}`,
          domain: `rls-a-${runSuffix}.example.invalid`,
        },
        {
          id: tenantBId,
          name: `RLS Tenant B ${runSuffix}`,
          slug: `rls-tenant-b-${runSuffix}`,
          domain: `rls-b-${runSuffix}.example.invalid`,
        },
      ],
    });

    await migratorPrisma.user.createMany({
      data: [
        {
          id: userAId,
          tenantId: tenantAId,
          roleId: role.id,
          email: `agent-a-${runSuffix}@rls.example.invalid`,
          fullName: 'Agent Alpha',
          passwordHash: '$2b$12$syntheticTestHashValueOnly000000000000000000000000000',
        },
        {
          id: userBId,
          tenantId: tenantBId,
          roleId: role.id,
          email: `agent-b-${runSuffix}@rls.example.invalid`,
          fullName: 'Agent Beta',
          passwordHash: '$2b$12$syntheticTestHashValueOnly000000000000000000000000000',
        },
      ],
    });

    await migratorPrisma.policyPack.createMany({
      data: [
        {
          id: packAId,
          tenantId: tenantAId,
          name: `Tenant A AML Pack ${runSuffix}`,
        },
        {
          id: packBId,
          tenantId: tenantBId,
          name: `Tenant B Legal Pack ${runSuffix}`,
        },
      ],
    });
  });

  afterAll(async () => {
    await migratorPrisma.policyPack.deleteMany({
      where: { id: { in: [packAId, packBId] } },
    });
    await migratorPrisma.user.deleteMany({
      where: { id: { in: [userAId, userBId] } },
    });
    await migratorPrisma.tenant.deleteMany({
      where: { id: { in: [tenantAId, tenantBId] } },
    });
    if (createdRoleId !== null) {
      await migratorPrisma.role.delete({ where: { id: createdRoleId } }).catch(() => undefined);
    }
    await runtimePrisma.$disconnect();
    await migratorPrisma.$disconnect();
  });

  it('isolates Tenant A queries via createTenantPrismaClient so Tenant B rows cannot be read', async () => {
    const tenantAPrisma = createTenantPrismaClient(runtimePrisma, tenantAId, {
      localRole: localRoleToEnforce,
    });

    const visibleUsers = await tenantAPrisma.user.findMany();
    expect(visibleUsers.map((u) => u.id)).toEqual([userAId]);

    const crossTenantUser = await tenantAPrisma.user.findUnique({
      where: { id: userBId },
    });
    expect(crossTenantUser).toBeNull();

    const visiblePacks = await tenantAPrisma.policyPack.findMany();
    expect(visiblePacks.map((p) => p.id)).toEqual([packAId]);
  });

  it('blocks cross-tenant updates and inserts under FORCE RLS', async () => {
    const tenantAPrisma = createTenantPrismaClient(runtimePrisma, tenantAId, {
      localRole: localRoleToEnforce,
    });

    const updateResult = await tenantAPrisma.user.updateMany({
      where: { id: userBId },
      data: { fullName: 'Cross Tenant Tamper Attempt' },
    });
    expect(updateResult.count).toBe(0);

    await expect(
      tenantAPrisma.policyPack.create({
        data: {
          tenantId: tenantBId,
          name: `Spoofed Pack ${runSuffix}`,
        },
      }),
    ).rejects.toThrow(/row-level security policy/i);
  });

  it('returns zero tenant rows when app.current_tenant is unset and isolates Tenant B via withTenantTransaction', async () => {
    const visibleWithoutTenant = await runtimePrisma.$transaction(async (tx) => {
      if (localRoleToEnforce !== undefined) {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE "${localRoleToEnforce}"`);
      }
      return tx.user.findMany({ where: { id: { in: [userAId, userBId] } } });
    });
    expect(visibleWithoutTenant).toEqual([]);

    const tenantBUsers = await withTenantTransaction(
      runtimePrisma,
      tenantBId,
      (tx) => tx.user.findMany(),
      { localRole: localRoleToEnforce },
    );
    expect(tenantBUsers.map((u) => u.id)).toEqual([userBId]);
  });
});
