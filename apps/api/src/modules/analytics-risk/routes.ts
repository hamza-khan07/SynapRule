import { Router } from 'express';
import { AnalyticsKpiQuerySchema, RoleName } from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { AnalyticsRiskController } from './controller.js';

/**
 * Analytics & Risk routes mounted under `/api/v1/analytics` (`FR-9.1`, `UC-17`).
 */
export function createAnalyticsRiskRouter(
  controller: AnalyticsRiskController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();

  router.get(
    '/kpis',
    auth.authenticate,
    auth.requireTenant({ excludePlatformTenant: true }),
    auth.requireRole(
      RoleName.MANAGER,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.AUDITOR,
    ),
    validateRequest({ query: AnalyticsKpiQuerySchema }),
    controller.getKpis,
  );

  return router;
}
