import { Router } from 'express';
import { z } from 'zod';
import {
  AskPolicyRequestSchema,
  RoleName,
  SubmitCoachingCheckRequestSchema,
  UuidSchema,
} from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { CoachingController } from './controller.js';

const CheckIdParamsSchema = z.object({ checkId: UuidSchema });
const ListChecksQuerySchema = z.object({
  mine: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Coaching & Ask-the-Policy routes (`FR-5.1`, `FR-5.6`, `FR-5.7`):
 * - `checksRouter` mounted at `/api/v1/checks`
 * - `coachingRouter` mounted at `/api/v1/coaching`
 */
export function createCoachingRouters(
  controller: CoachingController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): { checksRouter: Router; coachingRouter: Router } {
  const checksRouter = Router();
  const coachingRouter = Router();
  const tenantGuard = auth.requireTenant({ excludePlatformTenant: true });

  checksRouter.get(
    '/',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ query: ListChecksQuerySchema }),
    controller.listChecks,
  );

  checksRouter.post(
    '/',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
    ),
    validateRequest({ body: SubmitCoachingCheckRequestSchema }),
    controller.submitCheck,
  );

  checksRouter.get(
    '/:checkId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: CheckIdParamsSchema }),
    controller.getCheck,
  );

  coachingRouter.post(
    '/ask',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ body: AskPolicyRequestSchema }),
    controller.askPolicy,
  );

  return { checksRouter, coachingRouter };
}
