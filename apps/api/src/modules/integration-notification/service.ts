import type { NotificationDto } from '@synaprule/shared';
import { NotFoundError } from '../../shared/errors/app-error.js';
import type {
  CreateNotificationsInput,
  NotificationListResult,
  NotificationRepository,
} from './repository.js';

/**
 * In-app notification centre (`FR-C.6`). Users only ever see and update their own notifications.
 */
export class NotificationService {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  public async notify(input: CreateNotificationsInput): Promise<void> {
    const userIds = Array.from(new Set(input.userIds));
    if (userIds.length === 0) {
      return;
    }
    await this.repository.createMany({ ...input, userIds });
  }

  public async list(
    tenantId: string,
    userId: string,
    limit: number,
  ): Promise<NotificationListResult> {
    return this.repository.listForUser(tenantId, userId, limit);
  }

  public async markRead(
    tenantId: string,
    userId: string,
    notificationId: string,
  ): Promise<NotificationDto> {
    const updated = await this.repository.markRead(tenantId, userId, notificationId, this.now());
    if (!updated) {
      throw new NotFoundError('Notification not found');
    }
    return updated;
  }

  public async markAllRead(tenantId: string, userId: string): Promise<number> {
    return this.repository.markAllRead(tenantId, userId, this.now());
  }
}
