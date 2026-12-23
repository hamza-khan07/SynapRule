import crypto from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FlagStatus,
  LedgerEventType,
  RoleName,
  Severity,
  SubmissionStatus,
  VerdictDecision,
} from '@synaprule/shared';
import { loadLocalEnvFile, parseEnv } from '../../src/config/env.js';
import { PrismaCoachingRepository } from '../../src/modules/coaching/index.js';
import { PrismaNotificationRepository } from '../../src/modules/integration-notification/repository.js';
import {
  LedgerService,
  OversightService,
  PrismaOversightRepository,
} from '../../src/modules/oversight-audit/index.js';
import { createPrismaClient } from '../../src/shared/db/prisma.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

describe('PostgreSQL oversight, ledger listing and notification queries', () => {
  loadLocalEnvFile(path.resolve(process.cwd(), '.env'));
  const env = parseEnv(process.env);
  const migrator = createPrismaClient({
    databaseUrl: env.DATABASE_MIGRATE_URL ?? env.DATABASE_URL,
  });
  const runtime = createPrismaClient({ databaseUrl: env.DATABASE_URL });

  const suffix = crypto.randomUUID().slice(0, 8);
  const tenantId = crypto.randomUUID();
  const otherTenantId = crypto.randomUUID();
  const agentId = crypto.randomUUID();
  const officerId = crypto.randomUUID();
  const submissionId = crypto.randomUUID();
  const flagId = crypto.randomUUID();
  let dbOptions: { localRole?: string } = {};

  beforeAll(async () => {
    const [role] = await runtime.$queryRaw<Array<{ rolbypassrls: boolean }>>`
      SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user
    `;
    if (role?.rolbypassrls) {
      await migrator.$executeRawUnsafe('GRANT app_user TO CURRENT_USER');
      dbOptions = { localRole: 'app_user' };
    }

    for (const [id, slug] of [
      [tenantId, `oversight-${suffix}`],
      [otherTenantId, `oversight-other-${suffix}`],
    ] as const) {
      await migrator.tenant.create({
        data: { id, name: slug, slug, domain: `${slug}.example.invalid` },
      });
    }
    for (const [id, name, roleName] of [
      [agentId, 'Synthetic Agent', RoleName.FRONTLINE_AGENT],
      [officerId, 'Synthetic Officer', RoleName.COMPLIANCE_OFFICER],
    ] as const) {
      const roleRow = await migrator.role.upsert({
        where: { name: roleName },
        update: {},
        create: { name: roleName },
      });
      await migrator.user.create({
        data: {
          id,
          tenantId,
          roleId: roleRow.id,
          email: `${id}@example.invalid`,
          fullName: name,
          passwordHash: 'not-a-real-hash',
        },
      });
    }
    await migrator.submission.create({
      data: {
        id: submissionId,
        tenantId,
        userId: agentId,
        taskType: 'wire_transfer',
        fields: { amount: 900000 },
        status: SubmissionStatus.FLAGGED,
      },
    });
    const check = await migrator.coachingCheck.create({
      data: { tenantId, submissionId, status: 'FLAGGED', tierUsed: 'RULES', confidence: 0.9 },
    });
    await migrator.flag.create({
      data: {
        id: flagId,
        tenantId,
        coachingCheckId: check.id,
        fieldName: 'amount',
        severity: Severity.HIGH,
        reason: 'Amount is above the approval limit.',
        confidence: 0.9,
      },
    });
  });

  const JUSTIFICATION = 'Branch manager approval is on file.';

  async function seedFlaggedSubmission(severities: Severity[]) {
    const submission = await migrator.submission.create({
      data: {
        tenantId,
        userId: agentId,
        taskType: 'wire_transfer',
        fields: {},
        status: SubmissionStatus.FLAGGED,
      },
    });
    const check = await migrator.coachingCheck.create({
      data: {
        tenantId,
        submissionId: submission.id,
        status: 'FLAGGED',
        tierUsed: 'RULES',
        confidence: 1,
      },
    });
    const flagIds: string[] = [];
    for (const severity of severities) {
      const flag = await migrator.flag.create({
        data: { tenantId, coachingCheckId: check.id, severity, reason: 'Synthetic', confidence: 1 },
      });
      flagIds.push(flag.id);
    }
    const service = new OversightService({
      repository: new PrismaOversightRepository(runtime, dbOptions),
      coachingOversight: new PrismaCoachingRepository(runtime, dbOptions),
      eventBus: new DomainEventBus(),
    });
    return {
      flagIds,
      override: (id: string) =>
        service.overrideFlag(tenantId, agentId, { flagId: id, justification: JUSTIFICATION }),
      verdict: (caseId: string, decision: VerdictDecision) =>
        service.submitVerdict(tenantId, officerId, caseId, { decision, reason: 'Synthetic reason' }),
      submissionStatus: async () =>
        (await migrator.submission.findUniqueOrThrow({ where: { id: submission.id } })).status,
      flagStatus: async (id: string) =>
        (await migrator.flag.findUniqueOrThrow({ where: { id } })).status,
      cases: () =>
        migrator.escalationCase.findMany({
          where: { submissionId: submission.id },
          include: { verdict: true },
          orderBy: { createdAt: 'asc' },
        }),
    };
  }

  afterAll(async () => {
    await runtime.$disconnect();
    await migrator.$disconnect();
  });

  it('carries a flag from override to verdict with reviewer context, isolated by tenant', async () => {
    const coaching = new PrismaCoachingRepository(runtime, dbOptions);
    const oversight = new PrismaOversightRepository(runtime, dbOptions);

    expect(await coaching.getFlagForOversight(otherTenantId, flagId)).toBeNull();
    expect(await coaching.getFlagForOversight(tenantId, flagId)).toMatchObject({
      submissionId,
      submissionOwnerId: agentId,
      status: FlagStatus.OPEN,
    });

    await coaching.updateFlagOverrideOutcome(tenantId, {
      flagId,
      submissionId,
      flagStatus: FlagStatus.ESCALATED,
      submissionStatus: SubmissionStatus.ESCALATED,
      justification: 'Branch manager approval is on file.',
      actorUserId: agentId,
      overriddenAt: new Date(),
    });
    const created = await oversight.createEscalationCase({
      tenantId,
      flagId,
      submissionId,
      severity: Severity.HIGH,
      level: 1,
      assigneeId: null,
      slaDueAt: new Date(Date.now() + 3_600_000),
    });

    const details = await coaching.getFlagDetailsForOversight(tenantId, [flagId]);
    expect(details.get(flagId)).toEqual({
      fieldName: 'amount',
      flagStatus: FlagStatus.ESCALATED,
      reason: 'Amount is above the approval limit.',
      nonOverridable: false,
      confidence: 0.9,
      overrideJustification: 'Branch manager approval is on file.',
      overriddenByName: 'Synthetic Agent',
      taskType: 'wire_transfer',
      submissionFields: { amount: 900000 },
      citations: [],
    });
    expect((await coaching.getFlagDetailsForOversight(otherTenantId, [flagId])).size).toBe(0);

    const verdict = await oversight.recordSignedVerdict({
      tenantId,
      caseId: created.id,
      reviewerId: officerId,
      decision: VerdictDecision.APPROVE,
      reason: 'Approval letter checked.',
      feedbackLabel: null,
      signedAt: new Date(),
    });
    expect(verdict?.updatedCase.status).toBe('RESOLVED');
    expect(await coaching.getSubmissionOwnerId(tenantId, submissionId)).toBe(agentId);
    expect(await coaching.getSubmissionOwnerId(otherTenantId, submissionId)).toBeNull();
  });

  it('keeps the submission on hold while another flag is escalated', async () => {
    const s = await seedFlaggedSubmission([Severity.HIGH, Severity.MEDIUM]);
    const [high, medium] = s.flagIds as [string, string];

    const escalated = await s.override(high);
    await s.override(medium);
    expect(await s.flagStatus(medium)).toBe(FlagStatus.OVERRIDDEN);
    expect(await s.submissionStatus()).toBe(SubmissionStatus.ESCALATED);

    await s.verdict(escalated.escalationCaseId!, VerdictDecision.APPROVE);
    expect(await s.submissionStatus()).toBe(SubmissionStatus.APPROVED);
  });

  it('keeps the hold when simultaneous overrides hit the same submission', async () => {
    const s = await seedFlaggedSubmission([Severity.HIGH, Severity.MEDIUM, Severity.LOW]);
    await Promise.all(s.flagIds.map((id) => s.override(id)));
    expect(await s.submissionStatus()).toBe(SubmissionStatus.ESCALATED);
  });

  it('opens a new case when a returned flag is overridden again and keeps the old verdict', async () => {
    const s = await seedFlaggedSubmission([Severity.HIGH]);
    const [flag] = s.flagIds as [string];

    const first = await s.override(flag);
    await s.verdict(first.escalationCaseId!, VerdictDecision.RETURN);
    expect(await s.submissionStatus()).toBe(SubmissionStatus.DRAFT);

    const second = await s.override(flag);
    expect(second.escalationCaseId).not.toBe(first.escalationCaseId);
    expect(await s.submissionStatus()).toBe(SubmissionStatus.ESCALATED);
    const cases = await s.cases();
    expect(cases.map((c) => [c.status, c.verdict?.decision ?? null])).toEqual([
      ['RESOLVED', VerdictDecision.RETURN],
      ['OPEN', null],
    ]);

    await s.verdict(second.escalationCaseId!, VerdictDecision.APPROVE);
    expect(await s.submissionStatus()).toBe(SubmissionStatus.APPROVED);
  });

  it('allows only one unresolved case per flag', async () => {
    const s = await seedFlaggedSubmission([Severity.HIGH]);
    const [flag] = s.flagIds as [string];
    const results = await Promise.allSettled([s.override(flag), s.override(flag)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await s.cases()).toHaveLength(1);
    expect(await s.flagStatus(flag)).toBe(FlagStatus.ESCALATED);
  });

  it('pages ledger entries newest first and derives the last sign-in per user', async () => {
    const ledger = new LedgerService({ prisma: runtime, dbOptions });
    const append = (eventType: LedgerEventType, actorUserId: string | null) =>
      ledger.append({ tenantId, actorUserId, eventType, payload: {} });
    await append(LedgerEventType.LOGIN_SUCCESS, agentId);
    await append(LedgerEventType.LOGIN_FAILED, officerId);
    const lastLogin = await append(LedgerEventType.LOGIN_SUCCESS, agentId);

    const page = await ledger.listEntries(tenantId, { limit: 2 });
    expect(page.items.map((e) => e.seq)).toEqual([3, 2]);
    expect(page).toMatchObject({ totalCount: 3, latestSeq: 3 });
    const next = await ledger.listEntries(tenantId, { limit: 2, beforeSeq: 2 });
    expect(next.items.map((e) => e.seq)).toEqual([1]);
    const logins = await ledger.listEntries(tenantId, {
      limit: 50,
      eventType: LedgerEventType.LOGIN_SUCCESS,
    });
    expect(logins).toMatchObject({ totalCount: 2, latestSeq: 3 });
    expect((await ledger.listEntries(otherTenantId, { limit: 50 })).items).toEqual([]);

    expect(await ledger.getLastLoginByUser(tenantId)).toEqual(
      new Map([[agentId, lastLogin.createdAt]]),
    );
  });

  it('scopes notifications to the tenant and the user', async () => {
    const repo = new PrismaNotificationRepository(runtime, dbOptions);
    await repo.createMany({
      tenantId,
      userIds: [agentId, officerId],
      severity: Severity.INFO,
      title: 'Test',
      body: 'Synthetic notification',
    });

    const mine = await repo.listForUser(tenantId, agentId, 20);
    expect(mine.items).toHaveLength(1);
    expect(mine.unreadCount).toBe(1);
    const id = mine.items[0]!.id;
    expect(await repo.markRead(tenantId, officerId, id, new Date())).toBeNull();
    expect(await repo.markRead(otherTenantId, agentId, id, new Date())).toBeNull();
    expect((await repo.markRead(tenantId, agentId, id, new Date()))?.readAt).not.toBeNull();
    expect(await repo.markAllRead(tenantId, agentId, new Date())).toBe(0);
    expect(await repo.markAllRead(tenantId, officerId, new Date())).toBe(1);
  });
});
