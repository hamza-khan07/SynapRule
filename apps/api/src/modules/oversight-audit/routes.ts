import { Router } from 'express';
import { z } from 'zod';
import {
  LedgerEntriesQuerySchema,
  OverrideFlagRequestSchema,
  RoleName,
  SubmitVerdictRequestSchema,
  UuidSchema,
  VerifyLedgerQuerySchema,
} from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import {
  FlagOverrideBodySchema,
  ListCasesQuerySchema,
  type OversightAuditController,
} from './controller.js';

const FlagIdParamsSchema = z.object({ flagId: UuidSchema });
const CaseIdParamsSchema = z.object({ caseId: UuidSchema });

/**
 * Audit ledger verification and entry listing routes mounted under `/api/v1/audit` (`FR-7.1`, `FR-7.2`, `UC-18`).
 */
export function createOversightAuditRouter(
  controller: OversightAuditController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();

  router.get(
    '/ledger/verify',
    auth.authenticate,
    auth.requireTenant({ excludePlatformTenant: true }),
    auth.requireRole(RoleName.AUDITOR, RoleName.COMPLIANCE_OFFICER, RoleName.TENANT_ADMIN),
    validateRequest({ query: VerifyLedgerQuerySchema }),
    controller.verifyLedger,
  );

  router.get(
    '/ledger/entries',
    auth.authenticate,
    auth.requireTenant({ excludePlatformTenant: true }),
    auth.requireRole(RoleName.AUDITOR, RoleName.COMPLIANCE_OFFICER, RoleName.TENANT_ADMIN),
    validateRequest({ query: LedgerEntriesQuerySchema }),
    controller.listLedgerEntries,
  );

  return router;
}

/**
 * Human oversight routes mounted under `/api/v1/oversight` (`FR-7.4`, `FR-7.5`, `FR-7.7`, `UC-11`, `UC-14`).
 */
export function createOversightWorkflowRouter(
  controller: OversightAuditController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();
  const tenantGuard = auth.requireTenant({ excludePlatformTenant: true });

  router.post(
    '/overrides',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
    ),
    validateRequest({ body: OverrideFlagRequestSchema }),
    controller.overrideFlag,
  );

  router.post(
    '/flags/:flagId/override',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.FRONTLINE_AGENT,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.MANAGER,
    ),
    validateRequest({ params: FlagIdParamsSchema, body: FlagOverrideBodySchema }),
    controller.overrideFlag,
  );

  router.get(
    '/cases',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.AUDITOR,
      RoleName.MANAGER,
    ),
    validateRequest({ query: ListCasesQuerySchema }),
    controller.listCases,
  );

  router.get(
    '/cases/:caseId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.COMPLIANCE_OFFICER,
      RoleName.TENANT_ADMIN,
      RoleName.AUDITOR,
      RoleName.MANAGER,
    ),
    validateRequest({ params: CaseIdParamsSchema }),
    controller.getCase,
  );

  router.post(
    '/cases/:caseId/verdict',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.COMPLIANCE_OFFICER, RoleName.TENANT_ADMIN),
    validateRequest({ params: CaseIdParamsSchema, body: SubmitVerdictRequestSchema }),
    controller.submitVerdict,
  );

  return router;
}
