import bcrypt from 'bcryptjs';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  DomainEventTypes,
  Language,
  LedgerEventType,
  RoleName,
  TenantStatus,
  createDomainEvent,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import {
  LEDGER_CHECKPOINT_INTERVAL,
  canonicalJson,
  computeMerkleRoot,
  createOversightAuditModule,
  redactLedgerPayload,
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
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

describe('oversight-audit merkle, redaction, subscriber, and verify endpoint', () => {
  it('computes deterministic SHA-256 Merkle roots across 1, 2, 3, and 1,000 leaves', () => {
    const h1 = sha256Hex('entry-1');
    const h2 = sha256Hex('entry-2');
    const h3 = sha256Hex('entry-3');

    expect(computeMerkleRoot([h1])).toBe(h1);
    expect(computeMerkleRoot([h1, h2])).toBe(sha256Hex(`${h1}${h2}`));
    expect(computeMerkleRoot([h1, h2, h3])).toBe(
      sha256Hex(`${sha256Hex(`${h1}${h2}`)}${sha256Hex(`${h3}${h3}`)}`),
    );

    const leaves = Array.from({ length: LEDGER_CHECKPOINT_INTERVAL }, (_, idx) =>
      sha256Hex(`leaf-${idx + 1}`),
    );
    const root1 = computeMerkleRoot(leaves);
    expect(root1).toHaveLength(64);

    const tamperedLeaves = [...leaves];
    tamperedLeaves[499] = sha256Hex('tampered-leaf-500');
    expect(computeMerkleRoot(tamperedLeaves)).not.toBe(root1);
  });

  it('produces canonical JSON and redacts PII/secrets without redacting tokenVersion', () => {
    expect(canonicalJson({ b: 2, a: { d: 4, c: 3 }, skip: undefined })).toBe(
      '{"a":{"c":3,"d":4},"b":2}',
    );

    const redacted = redactLedgerPayload({
      note: 'Customer CNIC 35202-1234567-1 phone +923001234567 IBAN PK36SCBL0000001123456702',
      password: 'secret-value',
      tokenVersion: 3,
    });

    expect(redacted.note).toBe(
      'Customer CNIC [REDACTED_CNIC] phone [REDACTED_PHONE] IBAN [REDACTED_IBAN]',
    );
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.tokenVersion).toBe(3);
  });

  it('records DomainEventBus auth and compliance events via registerAuditLedgerSubscriber', async () => {
    const eventBus = new DomainEventBus();
    const appended: LedgerAppendInput[] = [];

    const unsubscribe = registerAuditLedgerSubscriber(eventBus, {
      append: async (input) => {
        appended.push(input);
        return {
          tenantId: input.tenantId,
          seq: appended.length,
          actorUserId: input.actorUserId,
          eventType: input.eventType,
          payload: input.payload,
          payloadHash: sha256Hex(canonicalJson(input.payload)),
          prevHash: sha256Hex('GENESIS'),
          hash: sha256Hex(String(appended.length)),
          createdAt: new Date().toISOString(),
        };
      },
    });

    const tenantId = '11111111-1111-4111-8111-111111111111';
    const userId = '22222222-2222-4222-8222-222222222222';

    await eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.AUTH_LOGIN_SUCCEEDED,
        tenantId,
        actorUserId: userId,
        payload: { userId, role: RoleName.AUDITOR },
      }),
    );

    await eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.AUTH_LOGIN_FAILED,
        tenantId,
        actorUserId: userId,
        payload: { userId, failedAttempts: 2 },
      }),
    );

    await eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
        tenantId,
        actorUserId: null,
        payload: {
          caseId: '33333333-3333-4333-8333-333333333333',
          flagId: '44444444-4444-4444-8444-444444444444',
          severity: 'CRITICAL',
          level: 2,
          assigneeId: null,
          slaDueAt: '2026-12-06T22:00:00.000Z',
        },
      }),
    );

    unsubscribe();

    expect(appended.map((item) => item.eventType)).toEqual([
      LedgerEventType.LOGIN_SUCCESS,
      LedgerEventType.LOGIN_FAILED,
      LedgerEventType.SLA_ESCALATED,
    ]);
    expect(appended[2]?.actorUserId).toBeNull();
  });

  it('protects GET /api/v1/audit/ledger/verify with RBAC and validates query bounds', async () => {
    const password = 'ChangeMeAudit!123';
    const passwordHash = await bcrypt.hash(password, 4);
    const tenantId = '11111111-1111-4111-8111-111111111111';

    const users: Array<{ id: string; email: string; role: RoleName }> = [
      {
        id: '20000000-0000-4000-8000-000000000001',
        email: 'auditor@bank.local',
        role: RoleName.AUDITOR,
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        email: 'agent@bank.local',
        role: RoleName.FRONTLINE_AGENT,
      },
    ];

    const repo: TenancyIdentityRepository = {
      lookupUserByEmail: async (email): Promise<AuthLookupUserRow | null> => {
        const u = users.find((x) => x.email === email.toLowerCase());
        if (!u) return null;
        return {
          id: u.id,
          tenantId,
          tenantSlug: 'demo-bank',
          tenantStatus: TenantStatus.ACTIVE,
          roleName: u.role,
          email: u.email,
          passwordHash,
          isActive: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
          tokenVersion: 0,
        };
      },
      recordFailedLoginAttempt: async () => {},
      resetLoginFailures: async () => {},
      getActiveUserById: async (_tid, uid): Promise<ActiveAuthUserRecord | null> => {
        const u = users.find((x) => x.id === uid);
        if (!u) return null;
        return {
          id: u.id,
          tenantId,
          tenantSlug: 'demo-bank',
          tenantStatus: TenantStatus.ACTIVE,
          email: u.email,
          fullName: u.role,
          role: u.role,
          teamId: null,
          language: Language.EN,
          tokenVersion: 0,
          isActive: true,
        };
      },
      listTenants: async () => [],
      getTenantById: async () => null,
      createTenantWithAdmin: async () => {
        throw new Error('Not used');
      },
      updateTenantStatus: async () => null,
      listUsersByTenant: async () => [],
    };

    const eventBus = new DomainEventBus();
    const tenancyIdentity = createTenancyIdentityModule({
      repository: repo,
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'audit-route-test-jwt-secret-must-be-32-chars',
      cookieSecure: false,
    });

    const mockPrisma = {} as never;
    const oversightAudit = createOversightAuditModule({
      prisma: mockPrisma,
      eventBus,
      auth: tenancyIdentity,
      registerSubscriber: false,
    });

    const verifySpy = vi.spyOn(oversightAudit.ledgerService, 'verify').mockResolvedValue({
      intact: true,
      entriesChecked: 5,
      checkpointsChecked: 0,
      firstBrokenSeq: null,
      brokenCheckpointSeq: null,
      verifiedAt: '2026-12-06T20:00:00.000Z',
    });

    const app = createApp({ tenancyIdentity, oversightAudit });

    const auditor = request.agent(app);
    await auditor.post('/api/v1/auth/login').send({ email: 'auditor@bank.local', password });

    const okRes = await auditor.get('/api/v1/audit/ledger/verify?fromSeq=1&toSeq=5');
    expect(okRes.status).toBe(200);
    expect(okRes.body.intact).toBe(true);
    expect(verifySpy).toHaveBeenCalledWith(tenantId, 1, 5);

    const badQuery = await auditor.get('/api/v1/audit/ledger/verify?fromSeq=10&toSeq=5');
    expect(badQuery.status).toBe(400);

    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({ email: 'agent@bank.local', password });
    const forbidden = await agent.get('/api/v1/audit/ledger/verify');
    expect(forbidden.status).toBe(403);
  });
});
