import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Language, RoleName, SectorType, TenantStatus } from '@synaprule/shared';
import { loadLocalEnvFile } from '../src/config/env.js';
import { createPrismaClient, withTenantTransaction } from '../src/shared/db/prisma.js';

export const SEED_BCRYPT_COST = 12;

export const SeedPasswordsEnvSchema = z.object({
  SEED_SUPER_ADMIN_PASSWORD: z.string().min(8),
  SEED_BANK_ADMIN_PASSWORD: z.string().min(8),
  SEED_BANK_CO_PASSWORD: z.string().min(8),
  SEED_BANK_AGENT_PASSWORD: z.string().min(8),
  SEED_BANK_MANAGER_PASSWORD: z.string().min(8),
  SEED_BANK_AUDITOR_PASSWORD: z.string().min(8),
  SEED_LAW_ADMIN_PASSWORD: z.string().min(8),
  SEED_LAW_AGENT_PASSWORD: z.string().min(8),
});

export type SeedPasswordsEnv = z.infer<typeof SeedPasswordsEnvSchema>;

/**
 * Validates required `SEED_*` password environment variables without echoing values.
 */
export function parseSeedPasswords(
  rawEnv: Record<string, string | undefined> = process.env,
): SeedPasswordsEnv {
  const parsed = SeedPasswordsEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const missingOrInvalid = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new Error(`Invalid seed password environment variables: ${missingOrInvalid.join('; ')}`);
  }
  return parsed.data;
}

const ROLE_DEFINITIONS: ReadonlyArray<{ name: RoleName; description: string }> = [
  { name: RoleName.PLATFORM_SUPER_ADMIN, description: 'Platform SaaS operator' },
  { name: RoleName.TENANT_ADMIN, description: 'Tenant workspace administrator' },
  { name: RoleName.COMPLIANCE_OFFICER, description: 'Compliance officer and case reviewer' },
  { name: RoleName.FRONTLINE_AGENT, description: 'Frontline / remote regulated staff' },
  { name: RoleName.MANAGER, description: 'Team manager / lead' },
  { name: RoleName.AUDITOR, description: 'Read-only internal or external auditor' },
  { name: RoleName.INTEGRATION_DEVELOPER, description: 'API, widget, and MCP integrator' },
];

interface SeedTenantSpec {
  slug: string;
  name: string;
  domain: string;
  sector: SectorType;
  confidenceThreshold: number;
  budgetDaily: number;
  budgetMonthly: number;
  defaultTeamName?: string;
}

const TENANT_SPECS: ReadonlyArray<SeedTenantSpec> = [
  {
    slug: 'platform',
    name: 'SynapRule Platform',
    domain: 'platform.synaprule.local',
    sector: SectorType.GENERAL,
    confidenceThreshold: 0.7,
    budgetDaily: 25,
    budgetMonthly: 500,
  },
  {
    slug: 'demo-bank',
    name: 'Demo Bank',
    domain: 'demobank.synaprule.local',
    sector: SectorType.BANKING,
    confidenceThreshold: 0.7,
    budgetDaily: 10,
    budgetMonthly: 200,
    defaultTeamName: 'Branch Operations',
  },
  {
    slug: 'demo-law',
    name: 'Demo Law Firm',
    domain: 'demolaw.synaprule.local',
    sector: SectorType.LEGAL,
    confidenceThreshold: 0.75,
    budgetDaily: 10,
    budgetMonthly: 200,
    defaultTeamName: 'Client Onboarding',
  },
];

interface SeedUserSpec {
  tenantSlug: string;
  role: RoleName;
  email: string;
  fullName: string;
  language: Language;
  assignDefaultTeam: boolean;
  passwordEnvKey: keyof SeedPasswordsEnv;
}

export const SEED_USER_SPECS: ReadonlyArray<SeedUserSpec> = [
  {
    tenantSlug: 'platform',
    role: RoleName.PLATFORM_SUPER_ADMIN,
    email: 'superadmin@platform.synaprule.local',
    fullName: 'Platform Super Admin',
    language: Language.EN,
    assignDefaultTeam: false,
    passwordEnvKey: 'SEED_SUPER_ADMIN_PASSWORD',
  },
  {
    tenantSlug: 'demo-bank',
    role: RoleName.TENANT_ADMIN,
    email: 'admin@demobank.synaprule.local',
    fullName: 'Demo Bank Admin',
    language: Language.EN,
    assignDefaultTeam: false,
    passwordEnvKey: 'SEED_BANK_ADMIN_PASSWORD',
  },
  {
    tenantSlug: 'demo-bank',
    role: RoleName.COMPLIANCE_OFFICER,
    email: 'co@demobank.synaprule.local',
    fullName: 'Demo Bank Compliance Officer',
    language: Language.EN,
    assignDefaultTeam: false,
    passwordEnvKey: 'SEED_BANK_CO_PASSWORD',
  },
  {
    tenantSlug: 'demo-bank',
    role: RoleName.FRONTLINE_AGENT,
    email: 'agent@demobank.synaprule.local',
    fullName: 'Demo Bank Agent',
    language: Language.EN,
    assignDefaultTeam: true,
    passwordEnvKey: 'SEED_BANK_AGENT_PASSWORD',
  },
  {
    tenantSlug: 'demo-bank',
    role: RoleName.MANAGER,
    email: 'manager@demobank.synaprule.local',
    fullName: 'Demo Bank Manager',
    language: Language.EN,
    assignDefaultTeam: true,
    passwordEnvKey: 'SEED_BANK_MANAGER_PASSWORD',
  },
  {
    tenantSlug: 'demo-bank',
    role: RoleName.AUDITOR,
    email: 'auditor@demobank.synaprule.local',
    fullName: 'Demo Bank Auditor',
    language: Language.EN,
    assignDefaultTeam: false,
    passwordEnvKey: 'SEED_BANK_AUDITOR_PASSWORD',
  },
  {
    tenantSlug: 'demo-law',
    role: RoleName.TENANT_ADMIN,
    email: 'admin@demolaw.synaprule.local',
    fullName: 'Demo Law Admin',
    language: Language.EN,
    assignDefaultTeam: false,
    passwordEnvKey: 'SEED_LAW_ADMIN_PASSWORD',
  },
  {
    tenantSlug: 'demo-law',
    role: RoleName.FRONTLINE_AGENT,
    email: 'agent@demolaw.synaprule.local',
    fullName: 'Demo Law Agent',
    language: Language.EN,
    assignDefaultTeam: true,
    passwordEnvKey: 'SEED_LAW_AGENT_PASSWORD',
  },
];

export interface SeedSummary {
  rolesCount: number;
  tenantsCount: number;
  teamsCount: number;
  usersCount: number;
}

/**
 * Idempotently seeds global roles, the reserved `'platform'` tenant + Super Admin,
 * Demo Bank users, and Demo Law Firm users using bcrypt cost 12 and `SEED_*` env vars.
 */
export async function runSeed(
  prisma: PrismaClient,
  rawEnv: Record<string, string | undefined> = process.env,
): Promise<SeedSummary> {
  const passwords = parseSeedPasswords(rawEnv);

  const roleIdByName = new Map<RoleName, string>();
  for (const roleDef of ROLE_DEFINITIONS) {
    const role = await prisma.role.upsert({
      where: { name: roleDef.name },
      update: { description: roleDef.description },
      create: { name: roleDef.name, description: roleDef.description },
    });
    roleIdByName.set(roleDef.name, role.id);
  }

  const tenantBySlug = new Map<string, { id: string; defaultTeamName?: string }>();
  for (const spec of TENANT_SPECS) {
    const tenant = await prisma.tenant.upsert({
      where: { slug: spec.slug },
      update: {
        name: spec.name,
        domain: spec.domain,
        sector: spec.sector,
        status: TenantStatus.ACTIVE,
        confidenceThreshold: spec.confidenceThreshold,
        budgetDaily: spec.budgetDaily,
        budgetMonthly: spec.budgetMonthly,
      },
      create: {
        slug: spec.slug,
        name: spec.name,
        domain: spec.domain,
        sector: spec.sector,
        status: TenantStatus.ACTIVE,
        confidenceThreshold: spec.confidenceThreshold,
        budgetDaily: spec.budgetDaily,
        budgetMonthly: spec.budgetMonthly,
      },
    });
    tenantBySlug.set(spec.slug, { id: tenant.id, defaultTeamName: spec.defaultTeamName });
  }

  let teamsCount = 0;
  let usersCount = 0;

  for (const [slug, tenantInfo] of tenantBySlug.entries()) {
    const tenantUsers = SEED_USER_SPECS.filter((u) => u.tenantSlug === slug);

    const hashedUsers = await Promise.all(
      tenantUsers.map(async (userSpec) => ({
        ...userSpec,
        passwordHash: await bcrypt.hash(passwords[userSpec.passwordEnvKey], SEED_BCRYPT_COST),
      })),
    );

    await withTenantTransaction(prisma, tenantInfo.id, async (tx) => {
      let defaultTeamId: string | null = null;
      if (tenantInfo.defaultTeamName !== undefined) {
        const team = await tx.team.upsert({
          where: {
            tenantId_name: {
              tenantId: tenantInfo.id,
              name: tenantInfo.defaultTeamName,
            },
          },
          update: {},
          create: {
            tenantId: tenantInfo.id,
            name: tenantInfo.defaultTeamName,
          },
        });
        defaultTeamId = team.id;
        teamsCount += 1;
      }

      for (const userSpec of hashedUsers) {
        const roleId = roleIdByName.get(userSpec.role);
        if (roleId === undefined) {
          throw new Error(`Missing role ID for ${userSpec.role}`);
        }
        const teamId = userSpec.assignDefaultTeam ? defaultTeamId : null;

        await tx.user.upsert({
          where: { email: userSpec.email },
          update: {
            tenantId: tenantInfo.id,
            roleId,
            teamId,
            fullName: userSpec.fullName,
            passwordHash: userSpec.passwordHash,
            language: userSpec.language,
            isActive: true,
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
          create: {
            tenantId: tenantInfo.id,
            roleId,
            teamId,
            email: userSpec.email,
            fullName: userSpec.fullName,
            passwordHash: userSpec.passwordHash,
            language: userSpec.language,
            isActive: true,
          },
        });
        usersCount += 1;
      }
    });
  }

  return {
    rolesCount: ROLE_DEFINITIONS.length,
    tenantsCount: TENANT_SPECS.length,
    teamsCount,
    usersCount,
  };
}

async function main(): Promise<void> {
  const seedDir = path.dirname(fileURLToPath(import.meta.url));
  loadLocalEnvFile(path.resolve(seedDir, '../.env'));
  loadLocalEnvFile(path.resolve(process.cwd(), '.env'));
  const migrateUrl = process.env.DATABASE_MIGRATE_URL ?? process.env.DATABASE_URL;
  if (!migrateUrl) {
    throw new Error('DATABASE_MIGRATE_URL or DATABASE_URL is required to run seed');
  }

  const prisma = createPrismaClient({ databaseUrl: migrateUrl });
  try {
    const summary = await runSeed(prisma, process.env);
    console.log(
      `[seed] Completed: ${summary.rolesCount} roles, ${summary.tenantsCount} tenants, ${summary.teamsCount} teams, ${summary.usersCount} users`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Seed failed';
    console.error(`[seed] ${message}`);
    process.exit(1);
  });
}
