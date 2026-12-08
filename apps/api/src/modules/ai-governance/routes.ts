import { Router } from 'express';
import {
  RoleName,
  UpdateAiGovernanceSettingsRequestSchema,
  UuidSchema,
} from '@synaprule/shared';
import { z } from 'zod';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import type { AiGovernanceController } from './controller.js';

const GovernanceSettingsQuerySchema = z.object({
  tenantId: UuidSchema.optional(),
});

const GovernanceUsageQuerySchema = z.object({
  tenantId: UuidSchema.optional(),
  days: z.coerce.number().int().min(1).max(90).default(14),
});

/**
 * AI Governance settings & spend usage routes mounted under `/api/v1/governance`.
 */
export function createAiGovernanceRouter(
  controller: AiGovernanceController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();

  router.get(
    '/settings',
    auth.authenticate,
    auth.requireTenant(),
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ query: GovernanceSettingsQuerySchema }),
    controller.getSettings,
  );

  router.put(
    '/settings',
    auth.authenticate,
    auth.requireTenant(),
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({
      query: GovernanceSettingsQuerySchema,
      body: UpdateAiGovernanceSettingsRequestSchema,
    }),
    controller.updateSettings,
  );

  router.get(
    '/usage',
    auth.authenticate,
    auth.requireTenant(),
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.PLATFORM_SUPER_ADMIN),
    validateRequest({ query: GovernanceUsageQuerySchema }),
    controller.getUsage,
  );

  return router;
}
