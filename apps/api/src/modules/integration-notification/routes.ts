import { Router } from 'express';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import {
  ListNotificationsQuerySchema,
  NotificationIdParamsSchema,
  type NotificationController,
} from './controller.js';

/**
 * Notification centre routes mounted under `/api/v1/notifications` (`FR-C.6`).
 * Open to every signed-in role; the service scopes each call to the caller's own rows.
 */
export function createNotificationsRouter(
  controller: NotificationController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireTenant'>,
): Router {
  const router = Router();
  router.use(auth.authenticate, auth.requireTenant());

  router.get('/', validateRequest({ query: ListNotificationsQuerySchema }), controller.list);
  router.post('/read-all', controller.markAllRead);
  router.post(
    '/:notificationId/read',
    validateRequest({ params: NotificationIdParamsSchema }),
    controller.markRead,
  );

  return router;
}
