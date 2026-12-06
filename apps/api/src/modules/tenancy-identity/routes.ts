import { Router } from 'express';
import { z } from 'zod';
import {
  CreateTenantRequestSchema,
  LoginRequestSchema,
  RoleName,
  UpdateTenantStatusRequestSchema,
  UuidSchema,
} from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { TenancyIdentityController } from './controller.js';
import type { AuthMiddleware } from './middleware.js';

const TenantIdParamsSchema = z.object({
  tenantId: UuidSchema,
});

const TenantStatusReasonBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .default({});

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
  tenantsRouter.post(
    '/',
    middleware.authenticate,
    middleware.requireTenant({ requirePlatformTenant: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ body: CreateTenantRequestSchema }),
    controller.createTenant,
  );
  tenantsRouter.get(
    '/:tenantId',
    middleware.authenticate,
    validateRequest({ params: TenantIdParamsSchema }),
    middleware.requireTenant({ paramKey: 'tenantId', allowPlatformSuperAdmin: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN, RoleName.TENANT_ADMIN),
    controller.getTenant,
  );
  tenantsRouter.post(
    '/:tenantId/suspend',
    middleware.authenticate,
    middleware.requireTenant({ requirePlatformTenant: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ params: TenantIdParamsSchema, body: TenantStatusReasonBodySchema }),
    controller.suspendTenant,
  );
  tenantsRouter.post(
    '/:tenantId/reactivate',
    middleware.authenticate,
    middleware.requireTenant({ requirePlatformTenant: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ params: TenantIdParamsSchema, body: TenantStatusReasonBodySchema }),
    controller.reactivateTenant,
  );
  tenantsRouter.patch(
    '/:tenantId/status',
    middleware.authenticate,
    middleware.requireTenant({ requirePlatformTenant: true }),
    middleware.requireRole(RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ params: TenantIdParamsSchema, body: UpdateTenantStatusRequestSchema }),
    controller.updateTenantStatus,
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
