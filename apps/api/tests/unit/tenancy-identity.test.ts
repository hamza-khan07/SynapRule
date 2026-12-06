import cookieParser from 'cookie-parser';
import express from 'express';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DomainEventTypes,
  Language,
  RoleName,
  SectorType,
  TenantStatus,
  type DomainEvent,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import { errorHandler } from '../../src/shared/middleware/index.js';
import {
  InMemorySessionStore,
  SESSION_COOKIE_NAME,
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

const JWT_TEST_SECRET = 'unit-test-jwt-secret-must-be-at-least-32-chars';
const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const TEAM_ID = '33333333-3333-4333-8333-333333333333';
const VALID_PASSWORD = 'ChangeMeBankAgent!123';

class FakeTenancyRepository implements TenancyIdentityRepository {
  public user: AuthLookupUserRow;
  public fullName = 'Demo Bank Agent';
  public teamId: string | null = TEAM_ID;
  public language: Language = Language.EN;

  constructor(passwordHash: string) {
    this.user = {
      id: USER_ID,
      tenantId: TENANT_ID,
      tenantSlug: 'demo-bank',
      tenantStatus: TenantStatus.ACTIVE,
      roleName: RoleName.FRONTLINE_AGENT,
      email: 'agent@demobank.synaprule.local',
      passwordHash,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 0,
    };
  }

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    if (email.toLowerCase() !== this.user.email.toLowerCase()) {
      return null;
    }
    return { ...this.user };
  }

  public async recordFailedLoginAttempt(
    _tenantId: string,
    _userId: string,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void> {
    this.user.failedLoginAttempts = failedLoginAttempts;
    this.user.lockedUntil = lockedUntil;
  }

  public async resetLoginFailures(): Promise<void> {
    this.user.failedLoginAttempts = 0;
    this.user.lockedUntil = null;
  }

  public async getActiveUserById(
    tenantId: string,
    userId: string,
  ): Promise<ActiveAuthUserRecord | null> {
    if (tenantId !== this.user.tenantId || userId !== this.user.id) {
      return null;
    }
    return {
      id: this.user.id,
      tenantId: this.user.tenantId,
      tenantSlug: this.user.tenantSlug,
      tenantStatus: this.user.tenantStatus,
      email: this.user.email,
      fullName: this.fullName,
      role: this.user.roleName,
      teamId: this.teamId,
      language: this.language,
      tokenVersion: this.user.tokenVersion,
      isActive: this.user.isActive,
    };
  }

  public async listTenants(): Promise<TenantDto[]> {
    return [
      {
        id: TENANT_ID,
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
    ];
  }

  public async getTenantById(tenantId: string): Promise<TenantDto | null> {
    const tenants = await this.listTenants();
    return tenants.find((t) => t.id === tenantId) ?? null;
  }

  public async createTenantWithAdmin(
    _input: CreateTenantWithAdminInput,
  ): Promise<CreateTenantWithAdminResult> {
    throw new Error('Not implemented in FakeTenancyRepository');
  }

  public async updateTenantStatus(): Promise<TenantDto | null> {
    return null;
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    if (tenantId !== this.user.tenantId) {
      return [];
    }
    return [
      {
        id: this.user.id,
        tenantId: this.user.tenantId,
        email: this.user.email,
        fullName: this.fullName,
        role: this.user.roleName,
        teamId: this.teamId,
        language: this.language,
        isActive: this.user.isActive,
        lockedUntil: this.user.lockedUntil ? this.user.lockedUntil.toISOString() : null,
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:00.000Z',
      },
    ];
  }
}

describe('tenancy-identity auth flows (HTTP + service)', () => {
  let currentNowMs: number;
  let repository: FakeTenancyRepository;
  let sessionStore: InMemorySessionStore;
  let eventBus: DomainEventBus;
  let emittedEvents: DomainEvent[];
  let passwordHash: string;

  beforeEach(async () => {
    currentNowMs = Date.parse('2026-12-06T12:00:00.000Z');
    passwordHash = await bcrypt.hash(VALID_PASSWORD, 4);
    repository = new FakeTenancyRepository(passwordHash);
    sessionStore = new InMemorySessionStore(() => currentNowMs);
    eventBus = new DomainEventBus();
    emittedEvents = [];
    eventBus.subscribeAll((event) => {
      emittedEvents.push(event);
    });
  });

  function buildTestApp() {
    const tenancyIdentity = createTenancyIdentityModule({
      repository,
      sessionStore,
      eventBus,
      jwtSecret: JWT_TEST_SECRET,
      cookieSecure: false,
      sessionInactivityMinutes: 30,
      now: () => new Date(currentNowMs),
    });

    const app = createApp({ tenancyIdentity });
    return { app, tenancyIdentity };
  }

  it('logs in with valid credentials, sets httpOnly cookie, serves GET /me & /auth/me, and logs out', async () => {
    const { app } = buildTestApp();
    const agent = request.agent(app);

    const loginRes = await agent.post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user).toMatchObject({
      id: USER_ID,
      tenantId: TENANT_ID,
      tenantSlug: 'demo-bank',
      role: RoleName.FRONTLINE_AGENT,
      email: 'agent@demobank.synaprule.local',
    });
    expect(loginRes.body.user.passwordHash).toBeUndefined();

    const setCookieHeader = loginRes.headers['set-cookie'];
    expect(Array.isArray(setCookieHeader)).toBe(true);
    const cookieStr = (setCookieHeader as unknown as string[])[0] ?? '';
    expect(cookieStr).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookieStr).toContain('HttpOnly');
    expect(cookieStr).toContain('SameSite=Lax');

    expect(emittedEvents.map((e) => e.type)).toEqual([DomainEventTypes.AUTH_LOGIN_SUCCEEDED]);

    // Advance 20 min (within 30-min sliding TTL) and call GET /api/v1/me and /api/v1/auth/me
    currentNowMs += 20 * 60 * 1000;
    const meRes = await agent.get('/api/v1/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('agent@demobank.synaprule.local');

    // Sliding refresh keeps session valid another 20 min later (40 min total since login)
    currentNowMs += 20 * 60 * 1000;
    const authMeRes = await agent.get('/api/v1/auth/me');
    expect(authMeRes.status).toBe(200);

    // Logout clears cookie and deletes Redis session
    const logoutRes = await agent.post('/api/v1/auth/logout');
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({ ok: true });

    const afterLogoutRes = await agent.get('/api/v1/me');
    expect(afterLogoutRes.status).toBe(401);
  });

  it('locks account for 15 minutes after 5 failed attempts, emits FAILED/LOCKED events, and unlocks after 15 minutes', async () => {
    const { app } = buildTestApp();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'agent@demobank.synaprule.local',
        password: 'WrongPassword!',
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }

    // 5th failure triggers 15-minute lockout
    const lockRes = await request(app).post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: 'WrongPassword!',
    });
    expect(lockRes.status).toBe(423);
    expect(lockRes.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(repository.user.failedLoginAttempts).toBe(5);
    expect(repository.user.lockedUntil).not.toBeNull();

    // Even valid password fails while locked
    const duringLockRes = await request(app).post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });
    expect(duringLockRes.status).toBe(423);

    const eventTypes = emittedEvents.map((e) => e.type);
    expect(eventTypes.filter((t) => t === DomainEventTypes.AUTH_LOGIN_FAILED)).toHaveLength(6);
    expect(eventTypes.filter((t) => t === DomainEventTypes.AUTH_ACCOUNT_LOCKED)).toHaveLength(1);

    // Advance past 15-minute lockout -> valid login succeeds and resets counters
    currentNowMs += 16 * 60 * 1000;
    const unlockRes = await request(app).post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });
    expect(unlockRes.status).toBe(200);
    expect(repository.user.failedLoginAttempts).toBe(0);
    expect(repository.user.lockedUntil).toBeNull();
  });

  it('immediately revokes active session when tokenVersion changes and enforces requireRole RBAC', async () => {
    const { tenancyIdentity } = buildTestApp();
    const rbacApp = express();
    rbacApp.use(cookieParser());
    rbacApp.use(express.json());
    rbacApp.use('/api/v1/auth', tenancyIdentity.authRouter);
    rbacApp.get('/api/v1/me', tenancyIdentity.authenticate, tenancyIdentity.meController);
    rbacApp.get(
      '/api/v1/test-admin-only',
      tenancyIdentity.authenticate,
      tenancyIdentity.requireRole(RoleName.TENANT_ADMIN),
      (_req, res) => {
        res.status(200).json({ ok: true });
      },
    );
    rbacApp.use(errorHandler);

    const agent = request.agent(rbacApp);
    await agent.post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });

    const forbiddenRes = await agent.get('/api/v1/test-admin-only');
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');

    const meBeforeBump = await agent.get('/api/v1/me');
    expect(meBeforeBump.status).toBe(200);

    // Bump tokenVersion -> immediate session invalidation
    repository.user.tokenVersion += 1;
    const meAfterBump = await agent.get('/api/v1/me');
    expect(meAfterBump.status).toBe(401);

    // Role promoted to TENANT_ADMIN -> new login succeeds on admin-only route
    repository.user.roleName = RoleName.TENANT_ADMIN;
    await agent.post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });
    const adminRes = await agent.get('/api/v1/test-admin-only');
    expect(adminRes.status).toBe(200);
    expect(adminRes.body).toEqual({ ok: true });
  });

  it('denies login for suspended tenants and unknown emails', async () => {
    const { app } = buildTestApp();

    const unknownRes = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });
    expect(unknownRes.status).toBe(401);

    repository.user.tenantStatus = TenantStatus.SUSPENDED;
    const suspendedRes = await request(app).post('/api/v1/auth/login').send({
      email: 'agent@demobank.synaprule.local',
      password: VALID_PASSWORD,
    });
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.error.code).toBe('TENANT_SUSPENDED');
  });
});
