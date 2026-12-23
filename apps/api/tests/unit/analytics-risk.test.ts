import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { CheckStatus, Language, RoleName, TenantStatus } from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  createAnalyticsRiskModule,
  type AnalyticsAggregatedMetrics,
  type AnalyticsKpiFilter,
  type AnalyticsRepository,
} from '../../src/modules/analytics-risk/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const TEAM_1 = '33333333-3333-4333-8333-333333333333';
const TEAM_2 = '44444444-4444-4444-8444-444444444444';
const CLAUSE_1 = '55555555-5555-4555-8555-555555555555';
const CLAUSE_2 = '66666666-6666-4666-8666-666666666666';
const MANAGER_ID = '77777777-7777-4777-8777-777777777777';
const AGENT_ID = '88888888-8888-4888-8888-888888888888';
const SUPER_ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const PLATFORM_TENANT_ID = '00000000-0000-4000-8000-000000000000';
const PASSWORD = 'ChangeMeAnalytics!123';

interface SyntheticCheckRecord {
  tenantId: string;
  teamId: string | null;
  status: CheckStatus;
  createdAt: Date;
  aiCostUsd: number;
  flags: Array<{
    overridden: boolean;
    clauseId: string;
    sectionNo: string;
    heading: string;
  }>;
}

class InMemoryAnalyticsRepository implements AnalyticsRepository {
  public readonly records: SyntheticCheckRecord[] = [];

  public async getAggregatedKpiMetrics(
    tenantId: string,
    filter: AnalyticsKpiFilter = {},
  ): Promise<AnalyticsAggregatedMetrics> {
    const matching = this.records.filter((r) => {
      if (r.tenantId !== tenantId) return false;
      if (filter.teamId && r.teamId !== filter.teamId) return false;
      if (filter.from && r.createdAt < filter.from) return false;
      if (filter.to && r.createdAt > filter.to) return false;
      return true;
    });

    const totalChecks = matching.length;
    const compliantChecks = matching.filter((r) => r.status === CheckStatus.COMPLIANT).length;
    const flaggedChecks = matching.filter(
      (r) => r.status === CheckStatus.FLAGGED || r.status === CheckStatus.ABSTAINED,
    ).length;

    let totalFlags = 0;
    let overriddenFlags = 0;
    const clauseCounts = new Map<
      string,
      { clauseId: string; sectionNo: string | null; heading: string | null; violationCount: number }
    >();

    for (const check of matching) {
      for (const flag of check.flags) {
        totalFlags += 1;
        if (flag.overridden) overriddenFlags += 1;

        const existing = clauseCounts.get(flag.clauseId);
        if (existing) {
          existing.violationCount += 1;
        } else {
          clauseCounts.set(flag.clauseId, {
            clauseId: flag.clauseId,
            sectionNo: flag.sectionNo,
            heading: flag.heading,
            violationCount: 1,
          });
        }
      }
    }

    const totalAiCostUsd = this.records
      .filter((r) => r.tenantId === tenantId)
      .filter((r) => !filter.from || r.createdAt >= filter.from)
      .filter((r) => !filter.to || r.createdAt <= filter.to)
      .reduce((acc, r) => acc + r.aiCostUsd, 0);

    return {
      totalChecks,
      compliantChecks,
      flaggedChecks,
      totalFlags,
      overriddenFlags,
      totalAiCostUsd,
      violationsByClause: Array.from(clauseCounts.values()),
    };
  }
}

class InMemoryAuthRepository implements TenancyIdentityRepository {
  private readonly byEmail = new Map<string, AuthLookupUserRow>();
  private readonly byId = new Map<string, ActiveAuthUserRecord>();

  constructor(passwordHash: string) {
    const users = [
      {
        id: MANAGER_ID,
        tenantId: TENANT_A,
        tenantSlug: 'demo-bank',
        email: 'manager@demobank.local',
        fullName: 'Branch Manager',
        role: RoleName.MANAGER,
      },
      {
        id: AGENT_ID,
        tenantId: TENANT_A,
        tenantSlug: 'demo-bank',
        email: 'agent@demobank.local',
        fullName: 'Frontline Agent',
        role: RoleName.FRONTLINE_AGENT,
      },
      {
        id: SUPER_ADMIN_ID,
        tenantId: PLATFORM_TENANT_ID,
        tenantSlug: 'platform',
        email: 'super@synaprule.local',
        fullName: 'Platform Super Admin',
        role: RoleName.PLATFORM_SUPER_ADMIN,
      },
    ];

    for (const u of users) {
      this.byEmail.set(u.email, {
        id: u.id,
        tenantId: u.tenantId,
        tenantSlug: u.tenantSlug,
        tenantStatus: TenantStatus.ACTIVE,
        roleName: u.role,
        email: u.email,
        passwordHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 0,
      });
      this.byId.set(u.id, {
        id: u.id,
        tenantId: u.tenantId,
        tenantSlug: u.tenantSlug,
        tenantStatus: TenantStatus.ACTIVE,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        teamId: null,
        language: Language.EN,
        isActive: true,
        tokenVersion: 0,
      });
    }
  }

  public async lookupUserByEmail(email: string) {
    return this.byEmail.get(email.toLowerCase()) ?? null;
  }
  public async getActiveUserById(_tid: string, uid: string) {
    return this.byId.get(uid) ?? null;
  }
  public async recordFailedLoginAttempt() {}
  public async resetLoginFailures() {}
  public async listTenants() {
    return [];
  }
  public async getTenantById() {
    return null;
  }
  public async createTenantWithAdmin(): Promise<never> {
    throw new Error('Not used');
  }
  public async updateTenantStatus() {
    return null;
  }
  public async listUsersByTenant() {
    return [];
  }
}

describe('analytics-risk KPIs (FR-9.1, UC-17)', () => {
  const passwordHash = bcrypt.hashSync(PASSWORD, 4);
  let repo: InMemoryAnalyticsRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    repo = new InMemoryAnalyticsRepository();
    const eventBus = new DomainEventBus();

    const tenancyIdentity = createTenancyIdentityModule({
      repository: new InMemoryAuthRepository(passwordHash),
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'analytics-test-secret-must-be-at-least-32-chars',
      cookieSecure: false,
    });

    const analyticsRisk = createAnalyticsRiskModule({
      repository: repo,
      auth: tenancyIdentity,
    });

    app = createApp({
      eventBus,
      tenancyIdentity,
      analyticsRisk,
    });
  });

  async function loginAs(email: string): Promise<string[]> {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as unknown as string[];
  }

  it('computes tenant-scoped adherence %, violations by clause, override ratio, cost per resolution, and team/date filters', async () => {
    repo.records.push(
      {
        tenantId: TENANT_A,
        teamId: TEAM_1,
        status: CheckStatus.COMPLIANT,
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
        aiCostUsd: 0.01,
        flags: [],
      },
      {
        tenantId: TENANT_A,
        teamId: TEAM_1,
        status: CheckStatus.COMPLIANT,
        createdAt: new Date('2026-12-06T10:00:00.000Z'),
        aiCostUsd: 0.01,
        flags: [],
      },
      {
        tenantId: TENANT_A,
        teamId: TEAM_1,
        status: CheckStatus.FLAGGED,
        createdAt: new Date('2026-12-06T12:00:00.000Z'),
        aiCostUsd: 0.02,
        flags: [
          {
            overridden: true,
            clauseId: CLAUSE_1,
            sectionNo: '2.1',
            heading: 'Cash Deposit Source Verification',
          },
          {
            overridden: false,
            clauseId: CLAUSE_2,
            sectionNo: '1.1',
            heading: 'CNIC Verification',
          },
        ],
      },
      {
        tenantId: TENANT_A,
        teamId: TEAM_2,
        status: CheckStatus.COMPLIANT,
        createdAt: new Date('2026-12-07T09:00:00.000Z'),
        aiCostUsd: 0,
        flags: [],
      },
      {
        tenantId: TENANT_A,
        teamId: TEAM_2,
        status: CheckStatus.ABSTAINED,
        createdAt: new Date('2026-12-07T11:00:00.000Z'),
        aiCostUsd: 0.01,
        flags: [
          {
            overridden: false,
            clauseId: CLAUSE_1,
            sectionNo: '2.1',
            heading: 'Cash Deposit Source Verification',
          },
        ],
      },
      // Tenant B data must NEVER pollute Tenant A KPIs
      {
        tenantId: TENANT_B,
        teamId: TEAM_1,
        status: CheckStatus.FLAGGED,
        createdAt: new Date('2026-12-07T11:00:00.000Z'),
        aiCostUsd: 99,
        flags: [
          {
            overridden: true,
            clauseId: CLAUSE_2,
            sectionNo: '1.1',
            heading: 'CNIC Verification',
          },
        ],
      },
    );

    const managerCookies = await loginAs('manager@demobank.local');

    // Tenant-wide KPIs: 3 compliant of 5 checks = 60%, 2 flaggedChecks, 1/3 overrideRatio = 0.3333
    // cost = 0.05 / 5 = 0.01 USD, CLAUSE_1 has 2 violations > CLAUSE_2 (1 violation)
    const fullRes = await request(app).get('/api/v1/analytics/kpis').set('Cookie', managerCookies);
    expect(fullRes.status).toBe(200);
    expect(fullRes.body).toEqual({
      adherencePercentage: 60,
      totalChecks: 5,
      flaggedChecks: 2,
      overrideRatio: 0.3333,
      costPerResolutionUsd: 0.01,
      violationsByClause: [
        {
          clauseId: CLAUSE_1,
          sectionNo: '2.1',
          heading: 'Cash Deposit Source Verification',
          violationCount: 2,
        },
        {
          clauseId: CLAUSE_2,
          sectionNo: '1.1',
          heading: 'CNIC Verification',
          violationCount: 1,
        },
      ],
    });

    // Team filter: TEAM_1 has 2 compliant / 3 checks = 66.67%, overrideRatio = 1/2 = 0.5
    const teamRes = await request(app)
      .get(`/api/v1/analytics/kpis?teamId=${TEAM_1}`)
      .set('Cookie', managerCookies);
    expect(teamRes.status).toBe(200);
    expect(teamRes.body.adherencePercentage).toBe(66.67);
    expect(teamRes.body.overrideRatio).toBe(0.5);

    // Date filter: strictly 2026-12-07 onward -> 1 compliant / 2 checks = 50%
    const dateRes = await request(app)
      .get('/api/v1/analytics/kpis?from=2026-12-07T00:00:00.000Z&to=2026-12-07T23:59:59.000Z')
      .set('Cookie', managerCookies);
    expect(dateRes.status).toBe(200);
    expect(dateRes.body.adherencePercentage).toBe(50);
    expect(dateRes.body.totalChecks).toBe(2);

    // Invalid date window (to < from) rejected with 400
    const badRange = await request(app)
      .get('/api/v1/analytics/kpis?from=2026-12-08T00:00:00.000Z&to=2026-12-07T00:00:00.000Z')
      .set('Cookie', managerCookies);
    expect(badRange.status).toBe(400);
  });

  it('enforces RBAC, blocks cross-tenant headers and platform tenant, and handles empty data cleanly', async () => {
    const managerCookies = await loginAs('manager@demobank.local');
    const agentCookies = await loginAs('agent@demobank.local');
    const superCookies = await loginAs('super@synaprule.local');

    // Empty tenant state returns zeroed KPIs
    const emptyRes = await request(app).get('/api/v1/analytics/kpis').set('Cookie', managerCookies);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual({
      adherencePercentage: 0,
      totalChecks: 0,
      flaggedChecks: 0,
      overrideRatio: 0,
      costPerResolutionUsd: 0,
      violationsByClause: [],
    });

    // Cross-tenant X-Tenant-Id header attempt is blocked
    const crossTenant = await request(app)
      .get('/api/v1/analytics/kpis')
      .set('Cookie', managerCookies)
      .set('X-Tenant-Id', TENANT_B);
    expect(crossTenant.status).toBe(403);

    // Frontline agent is forbidden
    const agentForbidden = await request(app)
      .get('/api/v1/analytics/kpis')
      .set('Cookie', agentCookies);
    expect(agentForbidden.status).toBe(403);

    // Platform super admin is blocked from tenant workspace analytics
    const platformBlocked = await request(app)
      .get('/api/v1/analytics/kpis')
      .set('Cookie', superCookies);
    expect(platformBlocked.status).toBe(403);
  });
});
