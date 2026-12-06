import { Router } from 'express';
import { LoginRequestSchema, RoleName } from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { TenancyIdentityController } from './controller.js';
import type { AuthMiddleware } from './middleware.js';

/**
 * Auth, tenant, and user routes with RBAC (`requireRole`) and tenant isolation (`requireTenant`).
 */
export function createTenancyIdentityRouter(
  controller: TenancyIdentityController,
  middleware: AuthMiddleware,
): {
  authRouter: Router;
  tenantsRouter: Router;
  usersRouter: Router;
} {
  const authRouter = Router();
  authRouter.post('/login', validateRequest({ body: LoginRequestSchema }), controller.login);
  authRouter.post(
    '/logout',
    middleware.authenticate,
    middleware.requireTenant(),
    controller.logout,
  );
  authRouter.get('/me', middleware.authenticate, middleware.requireTenant(), controller.me);

  const tenantsRouter = Router();
  tenantsRouter.get(
    '/',
    middleware.authenticate,
    middleware.requireTenant({ requirePlatformTenant: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN),
    controller.listTenants,
  );
  tenantsRouter.get(
    '/:tenantId',
    middleware.authenticate,
    middleware.requireTenant({ paramKey: 'tenantId', allowPlatformSuperAdmin: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN, RoleName.TENANT_ADMIN),
    controller.getTenant,
  );

  const usersRouter = Router();
  usersRouter.get(
    '/',
    middleware.authenticate,
    middleware.requireTenant({ excludePlatformTenant: true }),
    middleware.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER, RoleName.MANAGER),
    controller.listUsers,
  );

  return {
    authRouter,
    tenantsRouter,
    usersRouter,
  };
}
