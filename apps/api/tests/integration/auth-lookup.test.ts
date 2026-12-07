import path from 'node:path';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleName } from '@synaprule/shared';
import { loadLocalEnvFile, parseEnv } from '../../src/config/env.js';
import { PrismaTenancyIdentityRepository } from '../../src/modules/tenancy-identity/repository.js';
import { createPrismaClient } from '../../src/shared/db/prisma.js';

describe('PrismaTenancyIdentityRepository auth_lookup_user integration', () => {
  loadLocalEnvFile(path.resolve(process.cwd(), '.env'));
  const env = parseEnv(process.env);
  const prisma = createPrismaClient({ databaseUrl: env.DATABASE_URL });
  let localRole: string | undefined;

  beforeAll(async () => {
    const [roleInfo] = await prisma.$queryRaw<Array<{ rolbypassrls: boolean }>>`
      SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user
    `;
    if (roleInfo?.rolbypassrls) {
      await prisma.$executeRawUnsafe('GRANT app_user TO CURRENT_USER');
      localRole = 'app_user';
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('resolves seeded Demo Bank agent via auth_lookup_user and verifies SEED password + active record under RLS', async () => {
    const repo = new PrismaTenancyIdentityRepository(prisma, { localRole });
    const row = await repo.lookupUserByEmail('AGENT@DEMOBANK.SYNAPRULE.LOCAL');

    expect(row).not.toBeNull();
    expect(row?.tenantSlug).toBe('demo-bank');
    expect(row?.roleName).toBe(RoleName.FRONTLINE_AGENT);
    expect(row?.isActive).toBe(true);

    const seedPassword = process.env.SEED_BANK_AGENT_PASSWORD;
    expect(seedPassword).toBeTruthy();
    expect(await bcrypt.compare(seedPassword!, row!.passwordHash)).toBe(true);

    const activeUser = await repo.getActiveUserById(row!.tenantId, row!.id);
    expect(activeUser).toMatchObject({
      id: row!.id,
      tenantId: row!.tenantId,
      tenantSlug: 'demo-bank',
      role: RoleName.FRONTLINE_AGENT,
    });
  });
});
