import { Router } from 'express';
import { RoleName, VerifyLedgerQuerySchema } from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import type { OversightAuditController } from './controller.js';

/**
 * Audit & oversight routes mounted under `/api/v1/audit` (`FR-7.2`).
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

  return router;
}
