import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  Language,
  LedgerEventType,
  RoleName,
  SectorType,
  TenantStatus,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  canonicalJson,
  registerAuditLedgerSubscriber,
  sha256Hex,
  type LedgerAppendInput,
} from '../../src/modules/oversight-audit/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  CreateTenantWithAdminInput,
  CreateTenantWithAdminResult,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { ConflictError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const JWT_TEST_SECRET = 'tenant-lifecycle-test-secret-at-least-32-chars';
const PLATFORM_TENANT_ID = '10000000-0000-4000-8000-000000000001';
const SUPER_ADMIN_ID = '20000000-0000-4000-8000-000000000001';
const SUPER_ADMIN_PASSWORD = 'ChangeMeSuperAdmin!123';

interface StoredUser {
  id: string;
  tenantId: string;
  role: RoleName;
  email: string;
  fullName: string;
  passwordHash: string;
}

class InMemoryTenantLifecycleRepository implements TenancyIdentityRepository {
  public readonly tenants: TenantDto[] = [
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
  ];

  public readonly users: StoredUser[] = [];

  constructor(superAdminPasswordHash: string) {
    this.users.push({
      id: SUPER_ADMIN_ID,
      tenantId: PLATFORM_TENANT_ID,
      role: RoleName.PLATFORM_SUPER_ADMIN,
      email: 'superadmin@platform.synaprule.local',
      fullName: 'Platform Super Admin',
      passwordHash: superAdminPasswordHash,
    });
  }

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    const user = this.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!user) return null;
    const tenant = this.tenants.find((t) => t.id === user.tenantId);
    if (!tenant) return null;

    return {
      id: user.id,
      tenantId: user.tenantId,
      tenantSlug: tenant.slug,
      tenantStatus: tenant.status,
      roleName: user.role,
      email: user.email,
      passwordHash: user.passwordHash,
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
    const user = this.users.find((u) => u.tenantId === tenantId && u.id === userId);
    if (!user) return null;
    const tenant = this.tenants.find((t) => t.id === user.tenantId);
    if (!tenant) return null;

    return {
      id: user.id,
      tenantId: user.tenantId,
      tenantSlug: tenant.slug,
      tenantStatus: tenant.status,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      teamId: null,
      language: Language.EN,
      tokenVersion: 0,
      isActive: true,
    };
  }

  public async listTenants(): Promise<TenantDto[]> {
    return [...this.tenants];
  }

  public async getTenantById(tenantId: string): Promise<TenantDto | null> {
    return this.tenants.find((t) => t.id === tenantId) ?? null;
  }

  public async createTenantWithAdmin(
    input: CreateTenantWithAdminInput,
  ): Promise<CreateTenantWithAdminResult> {
    if (
      this.tenants.some((t) => t.slug === input.slug || t.domain === input.domain.toLowerCase()) ||
      this.users.some((u) => u.email === input.adminEmail.toLowerCase())
    ) {
      throw new ConflictError('Tenant slug, domain, or admin email already exists');
    }

    const now = new Date().toISOString();
    const tenant: TenantDto = {
      id: crypto.randomUUID(),
      name: input.name,
      slug: input.slug,
      domain: input.domain.toLowerCase(),
      sector: input.sector,
      status: TenantStatus.ACTIVE,
      confidenceThreshold: input.confidenceThreshold,
      budgetDaily: input.budgetDaily,
      budgetMonthly: input.budgetMonthly,
      dataSovereign: input.dataSovereign,
      createdAt: now,
      updatedAt: now,
    };
    this.tenants.push(tenant);

    const adminId = crypto.randomUUID();
    this.users.push({
      id: adminId,
      tenantId: tenant.id,
      role: RoleName.TENANT_ADMIN,
      email: input.adminEmail.toLowerCase(),
      fullName: input.adminName,
      passwordHash: input.adminPasswordHash,
    });

    const adminUser: UserDto = {
      id: adminId,
      tenantId: tenant.id,
      email: input.adminEmail.toLowerCase(),
      fullName: input.adminName,
      role: RoleName.TENANT_ADMIN,
      teamId: null,
      language: Language.EN,
      isActive: true,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    };

    return { tenant, adminUser };
  }

  public async updateTenantStatus(
    tenantId: string,
    status: TenantStatus,
  ): Promise<TenantDto | null> {
    const idx = this.tenants.findIndex((t) => t.id === tenantId);
    if (idx === -1) return null;
    const current = this.tenants[idx]!;
    const updated: TenantDto = {
      ...current,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.tenants[idx] = updated;
    return updated;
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

describe('Super Admin tenant lifecycle (create, suspend, reactivate + ledger events)', () => {
  let repo: InMemoryTenantLifecycleRepository;
  let ledgerEntries: LedgerAppendInput[];
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    const superHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 4);
    repo = new InMemoryTenantLifecycleRepository(superHash);
    ledgerEntries = [];
    const eventBus = new DomainEventBus();

    registerAuditLedgerSubscriber(eventBus, {
      append: async (input) => {
        ledgerEntries.push(input);
        return {
          tenantId: input.tenantId,
          seq: ledgerEntries.length,
          actorUserId: input.actorUserId,
          eventType: input.eventType,
          payload: input.payload,
          payloadHash: sha256Hex(canonicalJson(input.payload)),
          prevHash: sha256Hex('GENESIS'),
          hash: sha256Hex(String(ledgerEntries.length)),
          createdAt: new Date().toISOString(),
        };
      },
    });

    const tenancyIdentity = createTenancyIdentityModule({
      repository: repo,
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: JWT_TEST_SECRET,
      cookieSecure: false,
    });

    app = createApp({ tenancyIdentity });
  });

  it('creates, suspends, and reactivates a tenant with ledger events and blocks suspended tenant users', async () => {
    const superAdmin = request.agent(app);
    const superLogin = await superAdmin.post('/api/v1/auth/login').send({
      email: 'superadmin@platform.synaprule.local',
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(superLogin.status).toBe(200);

    // 1. Create tenant + admin user
    const createRes = await superAdmin.post('/api/v1/tenants').send({
      name: 'Crescent Microfinance',
      slug: 'crescent-mfi',
      domain: 'crescentmfi.pk',
      sector: SectorType.BANKING,
      budgetDaily: 15,
      budgetMonthly: 300,
      confidenceThreshold: 0.72,
      dataSovereign: false,
      adminEmail: 'admin@crescentmfi.pk',
      adminName: 'Bilal Ahmed',
      adminPassword: 'ChangeMeCrescent!123',
    });

    expect(createRes.status).toBe(201);
    expect(createRes.body.tenant).toMatchObject({
      slug: 'crescent-mfi',
      domain: 'crescentmfi.pk',
      status: TenantStatus.ACTIVE,
    });
    expect(createRes.body.adminUser.email).toBe('admin@crescentmfi.pk');
    expect(createRes.body.adminUser.passwordHash).toBeUndefined();

    const createdTenantId = createRes.body.tenant.id as string;

    // Duplicate slug rejected with 409
    const dupRes = await superAdmin.post('/api/v1/tenants').send({
      name: 'Duplicate',
      slug: 'crescent-mfi',
      domain: 'other.pk',
      adminEmail: 'other@other.pk',
      adminName: 'Other',
      adminPassword: 'ChangeMeCrescent!123',
    });
    expect(dupRes.status).toBe(409);

    // 2. Tenant Admin logs in and cannot call Super Admin suspend/create endpoints (403)
    const tenantAdmin = request.agent(app);
    const adminLogin = await tenantAdmin.post('/api/v1/auth/login').send({
      email: 'admin@crescentmfi.pk',
      password: 'ChangeMeCrescent!123',
    });
    expect(adminLogin.status).toBe(200);
    expect((await tenantAdmin.get('/api/v1/me')).status).toBe(200);
    expect((await tenantAdmin.post(`/api/v1/tenants/${createdTenantId}/suspend`)).status).toBe(403);

    // 3. Super Admin cannot suspend 'platform' system tenant
    const suspendPlatform = await superAdmin.post(`/api/v1/tenants/${PLATFORM_TENANT_ID}/suspend`);
    expect(suspendPlatform.status).toBe(400);

    // 4. Super Admin suspends Crescent Microfinance
    const suspendRes = await superAdmin
      .post(`/api/v1/tenants/${createdTenantId}/suspend`)
      .send({ reason: 'Compliance review hold' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.tenant.status).toBe(TenantStatus.SUSPENDED);

    // Existing active session is immediately rejected (401) and new login is blocked (403 TENANT_SUSPENDED)
    const meWhileSuspended = await tenantAdmin.get('/api/v1/me');
    expect(meWhileSuspended.status).toBe(401);

    const loginWhileSuspended = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@crescentmfi.pk',
      password: 'ChangeMeCrescent!123',
    });
    expect(loginWhileSuspended.status).toBe(403);
    expect(loginWhileSuspended.body.error.code).toBe('TENANT_SUSPENDED');

    // 5. Super Admin reactivates tenant -> login succeeds again
    const reactivateRes = await superAdmin
      .post(`/api/v1/tenants/${createdTenantId}/reactivate`)
      .send({ reason: 'Review cleared' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.tenant.status).toBe(TenantStatus.ACTIVE);

    const loginAfterReactivate = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@crescentmfi.pk',
      password: 'ChangeMeCrescent!123',
    });
    expect(loginAfterReactivate.status).toBe(200);

    // 6. Verify ledger events recorded for create, suspend, and reactivate
    expect(ledgerEntries.map((entry) => entry.eventType)).toEqual([
      LedgerEventType.LOGIN_SUCCESS, // super admin login
      LedgerEventType.TENANT_CREATED,
      LedgerEventType.LOGIN_SUCCESS, // tenant admin login
      LedgerEventType.TENANT_SUSPENDED,
      LedgerEventType.TENANT_REACTIVATED,
      LedgerEventType.LOGIN_SUCCESS, // tenant admin login after reactivate
    ]);
  });
});
