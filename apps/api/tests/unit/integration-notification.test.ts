import crypto from 'node:crypto';
import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DomainEventTypes,
  Language,
  RoleName,
  Severity,
  VerdictDecision,
  createDomainEvent,
  type AuthUserDto,
  type NotificationDto,
} from '@synaprule/shared';
import {
  createIntegrationNotificationModule,
  type CreateNotificationsInput,
  type NotificationRepository,
} from '../../src/modules/integration-notification/index.js';
import { UnauthorizedError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';
import { errorHandler } from '../../src/shared/middleware/index.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const OFFICER_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_ID = '44444444-4444-4444-8444-444444444444';
const SUBMISSION_ID = '55555555-5555-4555-8555-555555555555';
const CASE_ID = 'abcdef12-6666-4666-8666-666666666666';

class InMemoryNotificationRepo implements NotificationRepository {
  public readonly rows: NotificationDto[] = [];

  public async createMany(input: CreateNotificationsInput) {
    for (const userId of input.userIds) {
      this.rows.push({
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        userId,
        severity: input.severity,
        title: input.title,
        body: input.body,
        readAt: null,
        createdAt: new Date().toISOString(),
      });
    }
  }
  private own(tenantId: string, userId: string) {
    return this.rows.filter((r) => r.tenantId === tenantId && r.userId === userId);
  }
  public async listForUser(tenantId: string, userId: string, limit: number) {
    const own = this.own(tenantId, userId);
    return { items: own.slice(0, limit), unreadCount: own.filter((r) => !r.readAt).length };
  }
  public async markRead(tenantId: string, userId: string, id: string, readAt: Date) {
    const row = this.own(tenantId, userId).find((r) => r.id === id);
    if (!row) return null;
    row.readAt ??= readAt.toISOString();
    return row;
  }
  public async markAllRead(tenantId: string, userId: string, readAt: Date) {
    const unread = this.own(tenantId, userId).filter((r) => !r.readAt);
    for (const row of unread) row.readAt = readAt.toISOString();
    return unread.length;
  }
}

/** Test auth: the `x-test-user` header names the caller. */
const authenticate: RequestHandler = (req, _res, next) => {
  const id = req.header('x-test-user');
  if (!id) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }
  const user: AuthUserDto = {
    id,
    tenantId: TENANT_ID,
    tenantSlug: 'demo-bank',
    email: 'user@demobank.synaprule.local',
    fullName: 'Test User',
    role: RoleName.FRONTLINE_AGENT,
    teamId: null,
    language: Language.EN,
    tokenVersion: 0,
  };
  req.auth = { user, sessionId: 'test-session' };
  next();
};

describe('integration-notification: in-app notification centre (FR-C.6)', () => {
  let repo: InMemoryNotificationRepo;
  let eventBus: DomainEventBus;
  let app: express.Express;
  let usersByRole: Partial<Record<RoleName, string[]>>;

  beforeEach(() => {
    repo = new InMemoryNotificationRepo();
    eventBus = new DomainEventBus({
      onError: (err) => {
        throw err;
      },
    });
    usersByRole = {
      [RoleName.COMPLIANCE_OFFICER]: [OFFICER_ID],
      [RoleName.TENANT_ADMIN]: [ADMIN_ID],
    };
    const module = createIntegrationNotificationModule({
      repository: repo,
      eventBus,
      auth: { authenticate, requireTenant: () => (_req, _res, next) => next() },
      userDirectory: {
        listActiveUserIdsByRole: async (_tenantId, roles) =>
          roles.flatMap((role) => usersByRole[role] ?? []),
      },
      submissionOwners: {
        getSubmissionOwnerId: async (_tenantId, id) => (id === SUBMISSION_ID ? AGENT_ID : null),
      },
    });
    app = express();
    app.use(express.json());
    app.use('/api/v1/notifications', module.notificationsRouter);
    app.use(errorHandler);
  });

  const escalate = () =>
    eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_CASE_ESCALATED,
        tenantId: TENANT_ID,
        actorUserId: AGENT_ID,
        payload: {
          caseId: CASE_ID,
          flagId: crypto.randomUUID(),
          severity: Severity.CRITICAL,
          level: 1,
          assigneeId: null,
          slaDueAt: '2026-12-23T12:00:00.000Z',
        },
      }),
    );

  it('notifies compliance officers about escalations and falls back to tenant admins', async () => {
    await escalate();
    expect(repo.rows.map((r) => [r.userId, r.severity])).toEqual([[OFFICER_ID, Severity.CRITICAL]]);
    expect(repo.rows[0]?.body).toContain('#ABCDEF12');

    usersByRole[RoleName.COMPLIANCE_OFFICER] = [];
    await escalate();
    expect(repo.rows[1]?.userId).toBe(ADMIN_ID);
  });

  it('notifies the submitting agent of a verdict, and policy managers about ingestion results', async () => {
    await eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.OVERSIGHT_VERDICT_RECORDED,
        tenantId: TENANT_ID,
        actorUserId: OFFICER_ID,
        payload: {
          caseId: CASE_ID,
          verdictId: crypto.randomUUID(),
          submissionId: SUBMISSION_ID,
          decision: VerdictDecision.RETURN,
          feedbackLabel: null,
        },
      }),
    );
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]).toMatchObject({ userId: AGENT_ID, title: 'Submission returned' });

    await eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.POLICY_DOCUMENT_FAILED,
        tenantId: TENANT_ID,
        actorUserId: null,
        payload: {
          documentId: crypto.randomUUID(),
          documentVersionId: crypto.randomUUID(),
          status: 'FAILED',
          reason: 'internal parser detail',
        },
      }),
    );
    const failed = repo.rows.slice(1);
    expect(failed.map((r) => r.userId).sort()).toEqual([OFFICER_ID, ADMIN_ID].sort());
    expect(failed[0]?.body).not.toContain('internal parser detail');
  });

  it("lists and marks only the caller's own notifications", async () => {
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);
    await escalate();
    await escalate();
    const [first] = repo.rows;

    // Another user can neither see nor mark them
    const agentList = await request(app).get('/api/v1/notifications').set('x-test-user', AGENT_ID);
    expect(agentList.body).toEqual({ items: [], unreadCount: 0 });
    const foreign = await request(app)
      .post(`/api/v1/notifications/${first!.id}/read`)
      .set('x-test-user', AGENT_ID);
    expect(foreign.status).toBe(404);
    expect(first!.readAt).toBeNull();

    const read = await request(app)
      .post(`/api/v1/notifications/${first!.id}/read`)
      .set('x-test-user', OFFICER_ID);
    expect(read.status).toBe(200);
    expect(read.body.notification.readAt).not.toBeNull();

    const list = await request(app)
      .get('/api/v1/notifications?limit=1')
      .set('x-test-user', OFFICER_ID);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.unreadCount).toBe(1);

    const all = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('x-test-user', OFFICER_ID);
    expect(all.body).toEqual({ updatedCount: 1 });

    const badId = await request(app)
      .post('/api/v1/notifications/not-a-uuid/read')
      .set('x-test-user', OFFICER_ID);
    expect(badId.status).toBe(400);
  });
});
