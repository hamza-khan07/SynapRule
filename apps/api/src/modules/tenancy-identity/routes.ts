import { Router } from 'express';
import { LoginRequestSchema } from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { TenancyIdentityController } from './controller.js';
import type { AuthMiddleware } from './middleware.js';

/**
 * Auth & identity routes mounted under `/api/v1/auth` (plus `/api/v1/me` alias).
 */
export function createTenancyIdentityRouter(
  controller: TenancyIdentityController,
  middleware: AuthMiddleware,
): { authRouter: Router; meHandler: AuthMiddleware['authenticate'] } {
  const authRouter = Router();

  authRouter.post('/login', validateRequest({ body: LoginRequestSchema }), controller.login);
  authRouter.post('/logout', middleware.authenticate, controller.logout);
  authRouter.get('/me', middleware.authenticate, controller.me);

  return {
    authRouter,
    meHandler: middleware.authenticate,
  };
}
