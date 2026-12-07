import { Router } from 'express';
import { z } from 'zod';
import {
  CompileNaturalLanguageRuleRequestSchema,
  CreateRuleRequestSchema,
  RollbackRuleRequestSchema,
  RoleName,
  UuidSchema,
} from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import {
  CreateRuleVersionRequestSchema,
  ListRulesQuerySchema,
  RuleEngineController,
} from './controller.js';

const RuleIdParamsSchema = z.object({ ruleId: UuidSchema });
const RuleVersionParamsSchema = z.object({ ruleId: UuidSchema, versionId: UuidSchema });

/**
 * Compliance Rule Studio routes mounted under `/api/v1/rules` (`FR-3.5`..`FR-3.7`, `UC-07`, `UC-08`).
 */
export function createRuleEngineRouter(
  controller: RuleEngineController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();
  const tenantGuard = auth.requireTenant({ excludePlatformTenant: true });

  router.get(
    '/',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ query: ListRulesQuerySchema }),
    controller.listRules,
  );

  router.post(
    '/compile',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ body: CompileNaturalLanguageRuleRequestSchema }),
    controller.compileNaturalLanguageRule,
  );

  router.post(
    '/',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ body: CreateRuleRequestSchema }),
    controller.createRule,
  );

  router.get(
    '/:ruleId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: RuleIdParamsSchema }),
    controller.getRule,
  );

  router.patch(
    '/:ruleId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ params: RuleIdParamsSchema, body: CreateRuleVersionRequestSchema }),
    controller.createRuleVersion,
  );

  router.delete(
    '/:ruleId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ params: RuleIdParamsSchema }),
    controller.deleteRule,
  );

  router.get(
    '/:ruleId/versions',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: RuleIdParamsSchema }),
    controller.listVersions,
  );

  router.post(
    '/:ruleId/versions',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ params: RuleIdParamsSchema, body: CreateRuleVersionRequestSchema }),
    controller.createRuleVersion,
  );

  router.post(
    '/:ruleId/versions/:versionId/activate',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ params: RuleVersionParamsSchema }),
    controller.activateVersion,
  );

  router.post(
    '/:ruleId/rollback',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER),
    validateRequest({ params: RuleIdParamsSchema, body: RollbackRuleRequestSchema }),
    controller.rollbackRule,
  );

  return router;
}
