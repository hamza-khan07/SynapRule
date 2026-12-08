import express, { Router } from 'express';
import { z } from 'zod';
import { CreatePolicyPackRequestSchema, RoleName, UuidSchema } from '@synaprule/shared';
import { validateRequest } from '../../shared/middleware/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { PolicyManagementController, UpdatePolicyPackRequestSchema } from './controller.js';

const PackIdParamsSchema = z.object({ packId: UuidSchema });
const DocumentIdParamsSchema = z.object({ documentId: UuidSchema });
const VersionIdParamsSchema = z.object({ versionId: UuidSchema });

/**
 * Policy Pack & document ingestion routes mounted under `/api/v1/policies` (`FR-1.1`, `FR-1.8`).
 */
export function createPolicyManagementRouter(
  controller: PolicyManagementController,
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>,
): Router {
  const router = Router();
  const tenantGuard = auth.requireTenant({ excludePlatformTenant: true });

  router.get(
    '/packs',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    controller.listPacks,
  );

  router.post(
    '/packs',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN),
    validateRequest({ body: CreatePolicyPackRequestSchema }),
    controller.createPack,
  );

  router.get(
    '/packs/:packId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: PackIdParamsSchema }),
    controller.getPack,
  );

  router.patch(
    '/packs/:packId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN),
    validateRequest({ params: PackIdParamsSchema, body: UpdatePolicyPackRequestSchema }),
    controller.updatePack,
  );

  router.delete(
    '/packs/:packId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN),
    validateRequest({ params: PackIdParamsSchema }),
    controller.deletePack,
  );

  router.get(
    '/packs/:packId/documents',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.MANAGER,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: PackIdParamsSchema }),
    controller.listDocuments,
  );

  router.post(
    '/documents/upload',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN),
    express.raw({ type: 'multipart/form-data', limit: '52mb' }),
    controller.uploadDocument,
  );

  router.delete(
    '/documents/:documentId',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN),
    validateRequest({ params: DocumentIdParamsSchema }),
    controller.deleteDocument,
  );

  router.get(
    '/documents/versions/:versionId/status',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(RoleName.TENANT_ADMIN, RoleName.COMPLIANCE_OFFICER, RoleName.AUDITOR),
    validateRequest({ params: VersionIdParamsSchema }),
    controller.getVersionStatus,
  );

  router.get(
    '/documents/versions/:versionId/clauses',
    auth.authenticate,
    tenantGuard,
    auth.requireRole(
      RoleName.TENANT_ADMIN,
      RoleName.COMPLIANCE_OFFICER,
      RoleName.FRONTLINE_AGENT,
      RoleName.AUDITOR,
    ),
    validateRequest({ params: VersionIdParamsSchema }),
    controller.listClauses,
  );

  return router;
}
