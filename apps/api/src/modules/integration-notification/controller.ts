import type { NextFunction, Request, Response } from 'express';
import { UuidSchema, type AuthUserDto } from '@synaprule/shared';
import { z } from 'zod';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { NotificationService } from './service.js';

export const ListNotificationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const NotificationIdParamsSchema = z.object({ notificationId: UuidSchema });

function requireAuthUser(req: Request): AuthUserDto {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.auth.user;
}

/** HTTP controller for `/api/v1/notifications` (`FR-C.6`). */
export class NotificationController {
  constructor(private readonly service: NotificationService) {}

  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const { limit } = ListNotificationsQuerySchema.parse(req.query);
      res.status(200).json(await this.service.list(user.tenantId, user.id, limit));
    } catch (err) {
      next(err);
    }
  };

  public markRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const { notificationId } = NotificationIdParamsSchema.parse(req.params);
      const notification = await this.service.markRead(user.tenantId, user.id, notificationId);
      res.status(200).json({ notification });
    } catch (err) {
      next(err);
    }
  };

  public markAllRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const updatedCount = await this.service.markAllRead(user.tenantId, user.id);
      res.status(200).json({ updatedCount });
    } catch (err) {
      next(err);
    }
  };
}
