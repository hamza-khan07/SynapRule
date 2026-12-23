import type { PrismaClient } from '@prisma/client';
import type { NotificationDto, Severity } from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';

export interface CreateNotificationsInput {
  tenantId: string;
  userIds: string[];
  severity: Severity;
  title: string;
  body: string;
}

export interface NotificationListResult {
  items: NotificationDto[];
  unreadCount: number;
}

export interface NotificationRepository {
  createMany(input: CreateNotificationsInput): Promise<void>;
  listForUser(tenantId: string, userId: string, limit: number): Promise<NotificationListResult>;
  markRead(
    tenantId: string,
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationDto | null>;
  markAllRead(tenantId: string, userId: string, readAt: Date): Promise<number>;
}

function mapNotification(row: {
  id: string;
  tenantId: string;
  userId: string;
  severity: string;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
}): NotificationDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    severity: row.severity as Severity,
    title: row.title,
    body: row.body,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Prisma repository for `notification` (`FORCE RLS` via `withTenantTransaction`).
 * RLS isolates tenants only, so every read and update also filters by `userId`.
 */
export class PrismaNotificationRepository implements NotificationRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async createMany(input: CreateNotificationsInput): Promise<void> {
    const { tenantId, userIds, severity, title, body } = input;
    await withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.notification.createMany({
          data: userIds.map((userId) => ({ tenantId, userId, severity, title, body })),
        });
      },
      this.dbOptions,
    );
  }

  public async listForUser(
    tenantId: string,
    userId: string,
    limit: number,
  ): Promise<NotificationListResult> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.notification.findMany({
          where: { tenantId, userId },
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        const unreadCount = await tx.notification.count({
          where: { tenantId, userId, readAt: null },
        });
        return { items: rows.map(mapNotification), unreadCount };
      },
      this.dbOptions,
    );
  }

  public async markRead(
    tenantId: string,
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationDto | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.notification.updateMany({
          where: { id: notificationId, tenantId, userId, readAt: null },
          data: { readAt },
        });
        const row = await tx.notification.findFirst({
          where: { id: notificationId, tenantId, userId },
        });
        return row ? mapNotification(row) : null;
      },
      this.dbOptions,
    );
  }

  public async markAllRead(tenantId: string, userId: string, readAt: Date): Promise<number> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const result = await tx.notification.updateMany({
          where: { tenantId, userId, readAt: null },
          data: { readAt },
        });
        return result.count;
      },
      this.dbOptions,
    );
  }
}
