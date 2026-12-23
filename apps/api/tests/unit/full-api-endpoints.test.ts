import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CheckStatus,
  DomainEventTypes,
  Language,
  LlmProviderType,
  ModelTier,
  RoleName,
  SectorType,
  SubmissionStatus,
  TenantStatus,
  type AiGovernanceSettingsDto,
  type AiGovernanceUsageResponse,
  type AiUsageLogDto,
  type AuthUserDto,
  type CoachingCheckResponse,
  type CoachingCheckSummaryDto,
  type DomainEvent,
  type TeamDto,
  type TenantDto,
  type UpdateAiGovernanceSettingsRequest,
  type UserDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import { createAIGovernanceModule, type CostGovernorRepository } from '../../src/modules/ai-governance/index.js';
import { createAnalyticsRiskModule } from '../../src/modules/analytics-risk/index.js';
import { createCoachingModule, type CoachingRepository } from '../../src/modules/coaching/index.js';
import { createIntegrationNotificationModule } from '../../src/modules/integration-notification/index.js';
import { createOversightAuditModule, type LedgerService } from '../../src/modules/oversight-audit/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
  type ActiveAuthUserRecord,
  type AuthLookupUserRow,
  type CreateTenantWithAdminInput,
  type CreateTenantWithAdminResult,
  type CreateUserRepoInput,
  type TenancyIdentityRepository,
  type UpdateMyProfileInput,
  type UpdateUserRepoInput,
  type UpdateUserRepoResult,
} from '../../src/modules/tenancy-identity/index.js';
import { ConflictError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const JWT_SECRET = 'full-api-endpoints-test-secret-32chars';
const TEST_PASSWORD = 'ChangeMeFullApi!123';

const PLATFORM_TENANT_ID = '10000000-0000-4000-8000-000000000001';
const BANK_TENANT_ID = '20000000-0000-4000-8000-000000000002';
const SUPER_ADMIN_ID = '10000000-0000-4000-8000-000000000101';
const BANK_ADMIN_ID = '20000000-0000-4000-8000-000000000101';
const BANK_AGENT_ID = '20000000-0000-4000-8000-000000000102';
const BANK_AUDITOR_ID = '20000000-0000-4000-8000-000000000103';
const BANK_TEAM_ID = '20000000-0000-4000-8000-000000000201';
const SUBMISSION_ID = '30000000-0000-4000-8000-000000000302';

class InMemoryTenancyRepo implements TenancyIdentityRepository {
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
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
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
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
  ];

  public readonly teams: TeamDto[] = [
    {
      id: BANK_TEAM_ID,
      tenantId: BANK_TENANT_ID,
      name: 'Branch Operations',
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
  ];

  public readonly users: Array<UserDto & { tokenVersion: number; passwordHash: string }> = [];

  constructor(passwordHash: string) {
    this.users.push(
      {
        id: SUPER_ADMIN_ID,
        tenantId: PLATFORM_TENANT_ID,
        tenantName: 'SynapRule Platform',
        email: 'superadmin@platform.synaprule.local',
        fullName: 'Platform Super Admin',
        role: RoleName.PLATFORM_SUPER_ADMIN,
        teamId: null,
        language: Language.EN,
        isActive: true,
        lockedUntil: null,
        lastLoginAt: null,
        tokenVersion: 0,
        passwordHash,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      },
      {
        id: BANK_ADMIN_ID,
        tenantId: BANK_TENANT_ID,
        tenantName: 'Demo Bank',
        email: 'admin@demobank.synaprule.local',
        fullName: 'Demo Bank Admin',
        role: RoleName.TENANT_ADMIN,
        teamId: null,
        language: Language.EN,
        isActive: true,
        lockedUntil: null,
        lastLoginAt: '2026-12-08T10:00:00.000Z',
        tokenVersion: 0,
        passwordHash,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      },
      {
        id: BANK_AGENT_ID,
        tenantId: BANK_TENANT_ID,
        tenantName: 'Demo Bank',
        email: 'agent@demobank.synaprule.local',
        fullName: 'Demo Bank Agent',
        role: RoleName.FRONTLINE_AGENT,
        teamId: BANK_TEAM_ID,
        language: Language.EN,
        isActive: true,
        lockedUntil: null,
        lastLoginAt: null,
        tokenVersion: 0,
        passwordHash,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      },
      {
        id: BANK_AUDITOR_ID,
        tenantId: BANK_TENANT_ID,
        tenantName: 'Demo Bank',
        email: 'auditor@demobank.synaprule.local',
        fullName: 'Demo Bank Auditor',
        role: RoleName.AUDITOR,
        teamId: null,
        language: Language.EN,
        isActive: true,
        lockedUntil: null,
        lastLoginAt: null,
        tokenVersion: 0,
        passwordHash,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      },
    );
  }

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    const user = this.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!user) return null;
    const tenant = this.tenants.find((t) => t.id === user.tenantId)!;
    return {
      id: user.id,
      tenantId: user.tenantId,
      tenantSlug: tenant.slug,
      tenantStatus: tenant.status,
      roleName: user.role,
      email: user.email,
      passwordHash: user.passwordHash,
      isActive: user.isActive,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: user.tokenVersion,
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
    const tenant = this.tenants.find((t) => t.id === tenantId)!;
    return {
      id: user.id,
      tenantId: user.tenantId,
      tenantSlug: tenant.slug,
      tenantStatus: tenant.status,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      teamId: user.teamId,
      language: user.language,
      tokenVersion: user.tokenVersion,
      isActive: user.isActive,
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
    throw new Error('Not needed in test');
  }

  public async updateTenantStatus(): Promise<TenantDto | null> {
    return null;
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return this.users.filter((u) => u.tenantId === tenantId);
  }

  public async listAllNonPlatformUsers(): Promise<UserDto[]> {
    return this.users.filter((u) => u.tenantId !== PLATFORM_TENANT_ID);
  }

  public async findNonPlatformUserTenantId(userId: string): Promise<string | null> {
    const u = this.users.find((x) => x.id === userId && x.tenantId !== PLATFORM_TENANT_ID);
    return u ? u.tenantId : null;
  }

  public async createUser(input: CreateUserRepoInput): Promise<UserDto> {
    const tenant = this.tenants.find((t) => t.id === input.tenantId)!;
    const now = new Date().toISOString();
    const created: UserDto & { tokenVersion: number; passwordHash: string } = {
      id: `20000000-0000-4000-8000-${String(this.users.length + 500).padStart(12, '0')}`,
      tenantId: input.tenantId,
      tenantName: tenant.name,
      email: input.email.toLowerCase(),
      fullName: input.fullName,
      role: input.role,
      teamId: input.teamId,
      language: input.language,
      isActive: true,
      lockedUntil: null,
      lastLoginAt: null,
      tokenVersion: 0,
      passwordHash: input.passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    this.users.push(created);
    return created;
  }

  public async updateUser(input: UpdateUserRepoInput): Promise<UpdateUserRepoResult | null> {
    const idx = this.users.findIndex((u) => u.id === input.userId && u.tenantId === input.tenantId);
    if (idx === -1) return null;
    const prev = { ...this.users[idx]! };
    const next = {
      ...prev,
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.teamId !== undefined ? { teamId: input.teamId } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.language !== undefined ? { language: input.language } : {}),
      tokenVersion:
        (input.role !== undefined && input.role !== prev.role) || input.isActive === false
          ? prev.tokenVersion + 1
          : prev.tokenVersion,
      updatedAt: new Date().toISOString(),
    };
    this.users[idx] = next;
    return { previous: prev, updated: next, newTokenVersion: next.tokenVersion };
  }

  public async updateUserLanguage(
    tenantId: string,
    userId: string,
    language: Language,
  ): Promise<AuthUserDto | null> {
    return this.updateMyProfile(tenantId, userId, { language });
  }

  public async updateMyProfile(
    tenantId: string,
    userId: string,
    input: UpdateMyProfileInput,
  ): Promise<AuthUserDto | null> {
    const user = this.users.find((u) => u.tenantId === tenantId && u.id === userId);
    if (!user) return null;
    if (input.email !== undefined) {
      const normalizedEmail = input.email.toLowerCase();
      const collision = this.users.some((u) => u.id !== userId && u.email === normalizedEmail);
      if (collision) {
        throw new ConflictError(
          'An account with this email already exists',
          undefined,
          'EMAIL_EXISTS',
        );
      }
      user.email = normalizedEmail;
    }
    if (input.fullName !== undefined) user.fullName = input.fullName;
    if (input.language !== undefined) user.language = input.language;
    const tenant = this.tenants.find((t) => t.id === tenantId)!;
    return {
      id: user.id,
      tenantId: user.tenantId,
      tenantSlug: tenant.slug,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      teamId: user.teamId,
      language: user.language,
      tokenVersion: user.tokenVersion,
    };
  }

  public async listTeamsByTenant(tenantId: string): Promise<TeamDto[]> {
    return this.teams.filter((t) => t.tenantId === tenantId);
  }
}

class InMemoryCostGovRepo implements CostGovernorRepository {
  constructor(private readonly tenants: TenantDto[]) {}

  public async getTenantBudgetAndSpend(tenantId: string) {
    const t = this.tenants.find((x) => x.id === tenantId);
    if (!t) return null;
    return {
      limits: { budgetDailyUsd: t.budgetDaily, budgetMonthlyUsd: t.budgetMonthly },
      spend: { dailySpentUsd: 0.42, monthlySpentUsd: 3.15 },
    };
  }

  public async getGovernanceSettings(tenantId: string): Promise<AiGovernanceSettingsDto | null> {
    const t = this.tenants.find((x) => x.id === tenantId);
    if (!t) return null;
    return {
      tenantId: t.id,
      budgetDaily: t.budgetDaily,
      budgetMonthly: t.budgetMonthly,
      spentToday: 0.42,
      spentMonth: 3.15,
      confidenceThreshold: t.confidenceThreshold,
      dataSovereign: t.dataSovereign,
      providerOrder: [LlmProviderType.OLLAMA, LlmProviderType.CLOUD],
      updatedAt: t.updatedAt,
    };
  }

  public async updateGovernanceSettings(
    tenantId: string,
    input: UpdateAiGovernanceSettingsRequest,
  ): Promise<AiGovernanceSettingsDto | null> {
    const t = this.tenants.find((x) => x.id === tenantId);
    if (!t) return null;
    t.budgetDaily = input.budgetDaily;
    t.budgetMonthly = input.budgetMonthly;
    t.confidenceThreshold = input.confidenceThreshold;
    t.dataSovereign = input.dataSovereign;
    t.updatedAt = new Date().toISOString();
    return this.getGovernanceSettings(tenantId);
  }

  public async getDailySpendSeries(
    tenantId: string,
    days: number,
  ): Promise<AiGovernanceUsageResponse | null> {
    const t = this.tenants.find((x) => x.id === tenantId);
    if (!t) return null;
    return {
      tenantId,
      days,
      totalUsd: 0.42,
      series: Array.from({ length: days }, (_, i) => ({
        date: `2026-12-${String(i + 1).padStart(2, '0')}`,
        costUsd: i === days - 1 ? 0.42 : 0,
        requests: i === days - 1 ? 2 : 0,
      })),
    };
  }

  public async insertUsageLog(): Promise<AiUsageLogDto> {
    throw new Error('Not needed');
  }
}

class InMemoryCoachingRepo implements CoachingRepository {
  public async findByIdempotencyKey(): Promise<CoachingCheckResponse | null> {
    return null;
  }
  public async getCheckById(): Promise<CoachingCheckResponse | null> {
    return null;
  }
  public async saveCheckResult(): Promise<CoachingCheckResponse> {
    throw new Error('Not needed');
  }
  public async listChecks(
    _tenantId: string,
    options: { userId?: string; limit?: number },
  ): Promise<CoachingCheckSummaryDto[]> {
    return options.userId === BANK_AGENT_ID
      ? [
          {
            checkId: '30000000-0000-4000-8000-000000000901',
            submissionId: SUBMISSION_ID,
            taskType: 'kyc_onboarding',
            submissionStatus: SubmissionStatus.FLAGGED,
            checkStatus: CheckStatus.FLAGGED,
            tierUsed: ModelTier.RULES,
            confidence: 1,
            abstained: false,
            flagCount: 1,
            createdAt: '2026-12-08T09:00:00.000Z',
          },
        ]
      : [];
  }
}

describe('Core backend API endpoints (users, admin/users, me, teams, governance, checks, oversight, audit, analytics, and notifications)', () => {
  let passwordHash: string;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
  });

  function setupTestApp() {
    const eventBus = new DomainEventBus();
    const published: DomainEvent[] = [];
    eventBus.subscribe(DomainEventTypes.USER_CREATED, (e) => {
      published.push(e);
    });
    eventBus.subscribe(DomainEventTypes.USER_ROLE_CHANGED, (e) => {
      published.push(e);
    });
    eventBus.subscribe(DomainEventTypes.USER_DEACTIVATED, (e) => {
      published.push(e);
    });
    eventBus.subscribe(DomainEventTypes.GOVERNANCE_SETTINGS_UPDATED, (e) => {
      published.push(e);
    });

    const tenancyRepo = new InMemoryTenancyRepo(passwordHash);
    const tenancyIdentity = createTenancyIdentityModule({
      repository: tenancyRepo,
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: JWT_SECRET,
      cookieSecure: false,
    });

    const aiGovernance = createAIGovernanceModule({
      aiServiceBaseUrl: 'http://127.0.0.1:8000',
      costGovernorRepository: new InMemoryCostGovRepo(tenancyRepo.tenants),
      eventBus,
      auth: tenancyIdentity,
    });

    const coaching = createCoachingModule({
      repository: new InMemoryCoachingRepo(),
      ruleEngine: { evaluateTaskSubmission: async () => ({ flagged: false, flags: [], passingRules: [] }) },
      policyRetrieval: {
        searchHybridClauseCandidates: async () => [],
        getClausesWithDocumentsByIds: async () => new Map(),
      },
      aiGovernance: aiGovernance.facade,
      eventBus,
      auth: tenancyIdentity,
    });

    const listEntries = vi.fn(async () => ({ items: [], totalCount: 0, latestSeq: 0 }));
    const oversightAudit = createOversightAuditModule({
      ledgerService: { listEntries } as unknown as LedgerService,
      eventBus,
      auth: tenancyIdentity,
      coachingOversight: coaching.service,
      oversightRepository: {
        createEscalationCase: async () => {
          throw new Error('Not used');
        },
        listEscalationCases: async () => [],
        getEscalationCaseById: async () => null,
        recordSignedVerdict: async () => null,
      },
      registerSubscriber: false,
    });
    tenancyIdentity.service.setLastLoginProvider(async (tenantId) =>
      tenantId === BANK_TENANT_ID
        ? new Map([[BANK_AGENT_ID, '2026-12-09T09:00:00.000Z']])
        : new Map(),
    );

    const analyticsRisk = createAnalyticsRiskModule({
      repository: {
        getAggregatedKpiMetrics: async () => ({
          totalChecks: 0,
          compliantChecks: 0,
          flaggedChecks: 0,
          totalFlags: 0,
          overriddenFlags: 0,
          totalAiCostUsd: 0,
          violationsByClause: [],
        }),
      },
      auth: tenancyIdentity,
    });

    const integrationNotification = createIntegrationNotificationModule({
      repository: {
        createMany: async () => undefined,
        listForUser: async () => ({ items: [], unreadCount: 0 }),
        markRead: async () => null,
        markAllRead: async () => 0,
      },
      eventBus,
      auth: tenancyIdentity,
      userDirectory: tenancyIdentity.service,
      submissionOwners: coaching.service,
    });

    const app = createApp({
      tenancyIdentity,
      aiGovernance,
      coaching,
      oversightAudit,
      analyticsRisk,
      integrationNotification,
    });

    return { app, published, listEntries };
  }

  async function loginAs(app: ReturnType<typeof createApp>, email: string) {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as string[];
  }

  it('supports Super Admin cross-tenant users, Tenant Admin create/edit/deactivate, teams, and /me language preference', async () => {
    const { app, published } = setupTestApp();
    const superCookie = await loginAs(app, 'superadmin@platform.synaprule.local');
    const adminCookie = await loginAs(app, 'admin@demobank.synaprule.local');

    // G-1: Super Admin allowedMenus includes users-roles & GET /api/v1/admin/users lists non-platform users
    const superMe = await request(app).get('/api/v1/me').set('Cookie', superCookie);
    expect(superMe.status).toBe(200);
    expect(superMe.body.allowedMenus).toContain('users-roles');

    const crossList = await request(app).get('/api/v1/admin/users').set('Cookie', superCookie);
    expect(crossList.status).toBe(200);
    expect(crossList.body.items).toHaveLength(3);

    const deniedCross = await request(app).get('/api/v1/admin/users').set('Cookie', adminCookie);
    expect(deniedCross.status).toBe(403);

    // Invalid email & weak password validation on POST /api/v1/users
    const badEmailRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', adminCookie)
      .send({
        email: 'bad..email@demobank',
        fullName: 'Bad Email User',
        password: 'ChangeMeNew!123',
        role: RoleName.COMPLIANCE_OFFICER,
      });
    expect(badEmailRes.status).toBe(400);

    for (const weakPassword of ['short1!', 'NOLOWERCASE1!', 'NoNumber!pass', 'NoSpecialChar1']) {
      const weakPwdRes = await request(app)
        .post('/api/v1/users')
        .set('Cookie', adminCookie)
        .send({
          email: 'valid.user@demobank.synaprule.local',
          fullName: 'Weak Password User',
          password: weakPassword,
          role: RoleName.COMPLIANCE_OFFICER,
        });
      expect(weakPwdRes.status).toBe(400);
    }

    // G-2: Tenant Admin creates user & updates role + active state
    const createRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', adminCookie)
      .send({
        email: 'new.reviewer@demobank.synaprule.local',
        fullName: 'New Reviewer',
        password: 'ChangeMeNew!123',
        role: RoleName.COMPLIANCE_OFFICER,
        language: Language.EN,
      });
    expect(createRes.status).toBe(201);
    const createdId = createRes.body.user.id as string;
    expect(createRes.body.user.role).toBe(RoleName.COMPLIANCE_OFFICER);

    const patchRes = await request(app)
      .patch(`/api/v1/users/${createdId}`)
      .set('Cookie', adminCookie)
      .send({ role: RoleName.MANAGER, isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.user.role).toBe(RoleName.MANAGER);
    expect(patchRes.body.user.isActive).toBe(false);

    // Self-deactivation blocked
    const selfDeactivate = await request(app)
      .patch(`/api/v1/users/${BANK_ADMIN_ID}`)
      .set('Cookie', adminCookie)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);

    expect(published.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        DomainEventTypes.USER_CREATED,
        DomainEventTypes.USER_ROLE_CHANGED,
        DomainEventTypes.USER_DEACTIVATED,
      ]),
    );

    // G-14: PATCH /api/v1/me persists fullName, email, and language (and blocks duplicate email / empty payload)
    const emptyMeRes = await request(app).patch('/api/v1/me').set('Cookie', adminCookie).send({});
    expect(emptyMeRes.status).toBe(400);

    const dupEmailRes = await request(app)
      .patch('/api/v1/me')
      .set('Cookie', superCookie)
      .send({ email: 'admin@demobank.synaprule.local' });
    expect(dupEmailRes.status).toBe(409);
    expect(dupEmailRes.body.error.code).toBe('EMAIL_EXISTS');

    const superProfileRes = await request(app)
      .patch('/api/v1/me')
      .set('Cookie', superCookie)
      .send({
        fullName: 'Hamza Super Admin',
        email: 'Hamza.Super@platform.synaprule.local',
        language: Language.ROMAN_URDU,
      });
    expect(superProfileRes.status).toBe(200);
    expect(superProfileRes.body.user).toMatchObject({
      fullName: 'Hamza Super Admin',
      email: 'hamza.super@platform.synaprule.local',
      language: Language.ROMAN_URDU,
      role: RoleName.PLATFORM_SUPER_ADMIN,
      tenantSlug: 'platform',
    });

    const prefRes = await request(app)
      .patch('/api/v1/me')
      .set('Cookie', adminCookie)
      .send({ language: Language.UR });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.user.language).toBe(Language.UR);

    // G-15: GET /api/v1/teams lists tenant teams
    const teamsRes = await request(app).get('/api/v1/teams').set('Cookie', adminCookie);
    expect(teamsRes.status).toBe(200);
    expect(teamsRes.body.items[0].name).toBe('Branch Operations');
  });

  it('supports AI governance settings read/update + usage series, checks list, and the M7/M9/M10 routes', async () => {
    const { app, published, listEntries } = setupTestApp();
    const superCookie = await loginAs(app, 'superadmin@platform.synaprule.local');
    const adminCookie = await loginAs(app, 'admin@demobank.synaprule.local');
    const agentCookie = await loginAs(app, 'agent@demobank.synaprule.local');
    const auditorCookie = await loginAs(app, 'auditor@demobank.synaprule.local');

    // G-4 & G-5: governance settings + usage
    const getSettings = await request(app)
      .get('/api/v1/governance/settings')
      .set('Cookie', adminCookie);
    expect(getSettings.status).toBe(200);
    expect(getSettings.body.settings.spentToday).toBe(0.42);

    const putSettings = await request(app)
      .put(`/api/v1/governance/settings?tenantId=${BANK_TENANT_ID}`)
      .set('Cookie', superCookie)
      .send({
        budgetDaily: 15,
        budgetMonthly: 300,
        confidenceThreshold: 0.8,
        dataSovereign: true,
        providerOrder: [LlmProviderType.OLLAMA],
      });
    expect(putSettings.status).toBe(200);
    expect(putSettings.body.settings.dataSovereign).toBe(true);
    expect(published.some((e) => e.type === DomainEventTypes.GOVERNANCE_SETTINGS_UPDATED)).toBe(true);

    const usageRes = await request(app)
      .get('/api/v1/governance/usage?days=7')
      .set('Cookie', adminCookie);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.series).toHaveLength(7);

    // G-12: GET /api/v1/checks?mine=true
    const checksRes = await request(app).get('/api/v1/checks?mine=true').set('Cookie', agentCookie);
    expect(checksRes.status).toBe(200);
    expect(checksRes.body.items).toHaveLength(1);
    expect(checksRes.body.items[0].taskType).toBe('kyc_onboarding');

    // M7, M9 and M10 routes are mounted, tenant-scoped and role-guarded
    const cases = await request(app).get('/api/v1/oversight/cases').set('Cookie', adminCookie);
    expect(cases.status).toBe(200);
    expect(cases.body.cases).toEqual([]);

    const entries = await request(app)
      .get('/api/v1/audit/ledger/entries?limit=5&beforeSeq=9')
      .set('Cookie', auditorCookie);
    expect(entries.status).toBe(200);
    expect(entries.body).toEqual({ items: [], totalCount: 0, latestSeq: 0 });
    expect(listEntries).toHaveBeenCalledWith(BANK_TENANT_ID, { limit: 5, beforeSeq: 9 });
    expect(
      (await request(app).get('/api/v1/audit/ledger/entries').set('Cookie', agentCookie)).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/audit/ledger/entries?limit=500').set('Cookie', auditorCookie))
        .status,
    ).toBe(400);

    expect((await request(app).get('/api/v1/analytics/kpis').set('Cookie', adminCookie)).status).toBe(200);
    expect((await request(app).get('/api/v1/notifications').set('Cookie', agentCookie)).status).toBe(200);

    // lastLoginAt comes from the ledger through the provider port
    const usersRes = await request(app).get('/api/v1/users').set('Cookie', adminCookie);
    const users = usersRes.body.items as UserDto[];
    expect(users.find((u) => u.id === BANK_AGENT_ID)?.lastLoginAt).toBe('2026-12-09T09:00:00.000Z');
  });
});
