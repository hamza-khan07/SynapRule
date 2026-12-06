import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  Language,
  RoleName,
  SectorType,
  TenantStatus,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  InMemorySessionStore,
  ROLE_ALLOWED_MENUS,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  CreateTenantWithAdminInput,
  CreateTenantWithAdminResult,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const JWT_TEST_SECRET = 'rbac-test-jwt-secret-must-be-at-least-32-chars';
const PASSWORD = 'ChangeMeRbac!123';

const PLATFORM_TENANT_ID = '10000000-0000-4000-8000-000000000001';
const BANK_TENANT_ID = '20000000-0000-4000-8000-000000000002';
const LAW_TENANT_ID = '30000000-0000-4000-8000-000000000003';

interface StoredUser {
  id: string;
  tenantId: string;
  tenantSlug: string;
  role: RoleName;
  email: string;
  fullName: string;
}

class MultiRoleMemoryRepository implements TenancyIdentityRepository {
  private readonly tenants: TenantDto[] = [
    {
      id: PLATFORM_TENANT_ID,
      name: 'SynapRule Platform',
      slug: 'platform',
      domain: 'platform.synaprule.local',
      sector: SectorType.GENERAL,
      status: TenantStatus.ACTIVE,
      confidenceThreshold: 0.7,
      budgetDaily: 25,
      budgetMonthly: 500,
      dataSovereign: false,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      id: BANK_TENANT_ID,
      name: 'Demo Bank',
      slug: 'demo-bank',
      domain: 'demobank.synaprule.local',
      sector: SectorType.BANKING,
      status: TenantStatus.ACTIVE,
      confidenceThreshold: 0.7,
      budgetDaily: 10,
      budgetMonthly: 200,
      dataSovereign: false,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      id: LAW_TENANT_ID,
      name: 'Demo Law Firm',
      slug: 'demo-law',
      domain: 'demolaw.synaprule.local',
      sector: SectorType.LEGAL,
      status: TenantStatus.ACTIVE,
      confidenceThreshold: 0.75,
      budgetDaily: 10,
      budgetMonthly: 200,
      dataSovereign: false,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  ];

  private readonly users: StoredUser[] = [
    {
      id: '40000000-0000-4000-8000-000000000001',
      tenantId: PLATFORM_TENANT_ID,
      tenantSlug: 'platform',
      role: RoleName.PLATFORM_SUPER_ADMIN,
      email: 'super@platform.synaprule.local',
      fullName: 'Super Admin',
    },
    {
      id: '40000000-0000-4000-8000-000000000002',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.TENANT_ADMIN,
      email: 'admin@bank.synaprule.local',
      fullName: 'Bank Admin',
    },
    {
      id: '40000000-0000-4000-8000-000000000003',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.COMPLIANCE_OFFICER,
      email: 'co@bank.synaprule.local',
      fullName: 'Bank CO',
    },
    {
      id: '40000000-0000-4000-8000-000000000004',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.FRONTLINE_AGENT,
      email: 'agent@bank.synaprule.local',
      fullName: 'Bank Agent',
    },
    {
      id: '40000000-0000-4000-8000-000000000005',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.MANAGER,
      email: 'manager@bank.synaprule.local',
      fullName: 'Bank Manager',
    },
    {
      id: '40000000-0000-4000-8000-000000000006',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.AUDITOR,
      email: 'auditor@bank.synaprule.local',
      fullName: 'Bank Auditor',
    },
    {
      id: '40000000-0000-4000-8000-000000000007',
      tenantId: BANK_TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.INTEGRATION_DEVELOPER,
      email: 'dev@bank.synaprule.local',
      fullName: 'Bank Dev',
    },
  ];

  constructor(private readonly passwordHash: string) {}

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    const found = this.users.find((u) => u.email === email.toLowerCase());
    if (!found) {
      return null;
    }
    return {
      id: found.id,
      tenantId: found.tenantId,
      tenantSlug: found.tenantSlug,
      tenantStatus: TenantStatus.ACTIVE,
      roleName: found.role,
      email: found.email,
      passwordHash: this.passwordHash,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 0,
    };
  }

  public async recordFailedLoginAttempt(): Promise<void> {}
  public async resetLoginFailures(): Promise<void> {}

  public async getActiveUserById(
    tenantId: string,
    userId: string,
  ): Promise<ActiveAuthUserRecord | null> {
    const found = this.users.find((u) => u.tenantId === tenantId && u.id === userId);
    if (!found) {
      return null;
    }
    return {
      id: found.id,
      tenantId: found.tenantId,
      tenantSlug: found.tenantSlug,
      tenantStatus: TenantStatus.ACTIVE,
      email: found.email,
      fullName: found.fullName,
      role: found.role,
      teamId: null,
      language: Language.EN,
      tokenVersion: 0,
      isActive: true,
    };
  }

  public async listTenants(): Promise<TenantDto[]> {
    return this.tenants;
  }

  public async getTenantById(tenantId: string): Promise<TenantDto | null> {
    return this.tenants.find((t) => t.id === tenantId) ?? null;
  }

  public async createTenantWithAdmin(
    _input: CreateTenantWithAdminInput,
  ): Promise<CreateTenantWithAdminResult> {
    throw new Error('Not implemented in MultiRoleMemoryRepository');
  }

  public async updateTenantStatus(): Promise<TenantDto | null> {
    return null;
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return this.users
      .filter((u) => u.tenantId === tenantId)
      .map((u) => ({
        id: u.id,
        tenantId: u.tenantId,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        teamId: null,
        language: Language.EN,
        isActive: true,
        lockedUntil: null,
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:00.000Z',
      }));
  }
}

describe('RBAC requireRole + requireTenant enforcement across all roles', () => {
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
  });

  function buildRbacApp() {
    const tenancyIdentity = createTenancyIdentityModule({
      repository: new MultiRoleMemoryRepository(passwordHash),
      sessionStore: new InMemorySessionStore(),
      eventBus: new DomainEventBus(),
      jwtSecret: JWT_TEST_SECRET,
      cookieSecure: false,
    });
    return createApp({ tenancyIdentity });
  }

  async function loginAs(app: ReturnType<typeof createApp>, email: string) {
    const agent = request.agent(app);
    const res = await agent.post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    return agent;
  }

  it('enforces GET /api/v1/tenants for PLATFORM_SUPER_ADMIN only (403 for all other 6 roles)', async () => {
    const app = buildRbacApp();

    const unauth = await request(app).get('/api/v1/tenants');
    expect(unauth.status).toBe(401);

    const superAgent = await loginAs(app, 'super@platform.synaprule.local');
    const superRes = await superAgent.get('/api/v1/tenants');
    expect(superRes.status).toBe(200);
    expect(superRes.body.items).toHaveLength(3);

    const nonSuperEmails = [
      'admin@bank.synaprule.local',
      'co@bank.synaprule.local',
      'agent@bank.synaprule.local',
      'manager@bank.synaprule.local',
      'auditor@bank.synaprule.local',
      'dev@bank.synaprule.local',
    ];

    for (const email of nonSuperEmails) {
      const agent = await loginAs(app, email);
      const res = await agent.get('/api/v1/tenants');
      expect(res.status).toBe(403);
    }
  });

  it('enforces GET /api/v1/tenants/:tenantId cross-tenant check and role check', async () => {
    const app = buildRbacApp();

    const bankAdmin = await loginAs(app, 'admin@bank.synaprule.local');
    // Own tenant allowed
    const ownTenantRes = await bankAdmin.get(`/api/v1/tenants/${BANK_TENANT_ID}`);
    expect(ownTenantRes.status).toBe(200);
    expect(ownTenantRes.body.tenant.slug).toBe('demo-bank');

    // Cross-tenant rejected by requireTenant
    const crossTenantRes = await bankAdmin.get(`/api/v1/tenants/${LAW_TENANT_ID}`);
    expect(crossTenantRes.status).toBe(403);
    expect(crossTenantRes.body.error.code).toBe('TENANT_MISMATCH');

    // Platform Super Admin allowed across tenants
    const superAdmin = await loginAs(app, 'super@platform.synaprule.local');
    const superCrossRes = await superAdmin.get(`/api/v1/tenants/${LAW_TENANT_ID}`);
    expect(superCrossRes.status).toBe(200);
    expect(superCrossRes.body.tenant.slug).toBe('demo-law');

    // Non-admin role on own tenant rejected by requireRole
    const bankAgent = await loginAs(app, 'agent@bank.synaprule.local');
    const agentRes = await bankAgent.get(`/api/v1/tenants/${BANK_TENANT_ID}`);
    expect(agentRes.status).toBe(403);
  });

  it('enforces GET /api/v1/users allowed vs forbidden per role and X-Tenant-Id check', async () => {
    const app = buildRbacApp();

    const allowedEmails = [
      'admin@bank.synaprule.local',
      'co@bank.synaprule.local',
      'manager@bank.synaprule.local',
    ];
    for (const email of allowedEmails) {
      const agent = await loginAs(app, email);
      const res = await agent.get('/api/v1/users');
      expect(res.status).toBe(200);
      expect(res.body.items.every((u: UserDto) => u.tenantId === BANK_TENANT_ID)).toBe(true);

      // Spoofing another tenant via X-Tenant-Id header is blocked
      const spoofedHeaderRes = await agent.get('/api/v1/users').set('X-Tenant-Id', LAW_TENANT_ID);
      expect(spoofedHeaderRes.status).toBe(403);
      expect(spoofedHeaderRes.body.error.code).toBe('TENANT_MISMATCH');
    }

    const forbiddenEmails = [
      'agent@bank.synaprule.local',
      'auditor@bank.synaprule.local',
      'dev@bank.synaprule.local',
      'super@platform.synaprule.local', // excluded from tenant-workspace user lists
    ];
    for (const email of forbiddenEmails) {
      const agent = await loginAs(app, email);
      const res = await agent.get('/api/v1/users');
      expect(res.status).toBe(403);
    }
  });

  it('returns role-filtered allowedMenus on GET /api/v1/me for every role (FR-C.3)', async () => {
    const app = buildRbacApp();

    const roleEmails: Array<[RoleName, string]> = [
      [RoleName.PLATFORM_SUPER_ADMIN, 'super@platform.synaprule.local'],
      [RoleName.TENANT_ADMIN, 'admin@bank.synaprule.local'],
      [RoleName.COMPLIANCE_OFFICER, 'co@bank.synaprule.local'],
      [RoleName.FRONTLINE_AGENT, 'agent@bank.synaprule.local'],
      [RoleName.MANAGER, 'manager@bank.synaprule.local'],
      [RoleName.AUDITOR, 'auditor@bank.synaprule.local'],
      [RoleName.INTEGRATION_DEVELOPER, 'dev@bank.synaprule.local'],
    ];

    for (const [role, email] of roleEmails) {
      const agent = await loginAs(app, email);
      const res = await agent.get('/api/v1/me');
      expect(res.status).toBe(200);
      expect(res.body.allowedMenus).toEqual(ROLE_ALLOWED_MENUS[role]);
    }
  });
});
