import type { NextFunction, Request, Response } from 'express';
import {
  SectorTypeSchema,
  UploadPolicyDocumentMetadataSchema,
  type CreatePolicyPackRequest,
} from '@synaprule/shared';
import { z } from 'zod';
import { BadRequestError, UnauthorizedError } from '../../shared/errors/app-error.js';
import type { PolicyManagementService } from './service.js';

export const UpdatePolicyPackRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    sector: SectorTypeSchema.optional(),
    version: z.string().trim().min(1).max(32).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

function extractUuidParam(req: Request, paramName: string): string {
  const value = req.params[paramName];
  if (typeof value !== 'string' || value.length === 0) {
    throw new BadRequestError(`Missing ${paramName} parameter`);
  }
  return value;
}

function getOptionalFormField(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * HTTP controller for `/api/v1/policies/*` (`FR-1.1`, `FR-1.8`).
 */
export class PolicyManagementController {
  constructor(private readonly service: PolicyManagementService) {}

  public listPacks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const items = await this.service.listPolicyPacks(req.auth.user.tenantId);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public getPack = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const packId = extractUuidParam(req, 'packId');
      const pack = await this.service.getPolicyPack(req.auth.user.tenantId, packId);
      res.status(200).json({ pack });
    } catch (err) {
      next(err);
    }
  };

  public createPack = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const body = req.body as CreatePolicyPackRequest;
      const pack = await this.service.createPolicyPack(req.auth.user.tenantId, body);
      res.status(201).json({ pack });
    } catch (err) {
      next(err);
    }
  };

  public updatePack = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const packId = extractUuidParam(req, 'packId');
      const body = req.body as z.infer<typeof UpdatePolicyPackRequestSchema>;
      const pack = await this.service.updatePolicyPack(req.auth.user.tenantId, packId, body);
      res.status(200).json({ pack });
    } catch (err) {
      next(err);
    }
  };

  public deletePack = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const packId = extractUuidParam(req, 'packId');
      await this.service.deletePolicyPack(req.auth.user.tenantId, packId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };

  public deleteDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const documentId = extractUuidParam(req, 'documentId');
      await this.service.deleteDocument(req.auth.user.tenantId, documentId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };

  public listDocuments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const packId = extractUuidParam(req, 'packId');
      const items = await this.service.listDocuments(req.auth.user.tenantId, packId);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public uploadDocument = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');

      const contentType = req.header('content-type') ?? '';
      if (!contentType.toLowerCase().includes('multipart/form-data')) {
        throw new BadRequestError(
          'Expected multipart/form-data upload',
          undefined,
          'INVALID_CONTENT_TYPE',
        );
      }

      if (!Buffer.isBuffer(req.body)) {
        throw new BadRequestError(
          'Invalid multipart upload payload',
          undefined,
          'INVALID_MULTIPART',
        );
      }

      const formData = await new Response(new Uint8Array(req.body), {
        headers: { 'content-type': contentType },
      }).formData();

      const fileEntry = formData.get('file');
      if (
        fileEntry === null ||
        typeof fileEntry === 'string' ||
        typeof fileEntry.arrayBuffer !== 'function'
      ) {
        throw new BadRequestError('Multipart field "file" is required', undefined, 'FILE_REQUIRED');
      }

      const metadata = UploadPolicyDocumentMetadataSchema.parse({
        policyPackId: getOptionalFormField(formData, 'policyPackId'),
        title: getOptionalFormField(formData, 'title'),
        documentType: getOptionalFormField(formData, 'documentType'),
        versionLabel: getOptionalFormField(formData, 'versionLabel'),
        effectiveDate: getOptionalFormField(formData, 'effectiveDate'),
      });

      const buffer = Buffer.from(await fileEntry.arrayBuffer());
      const uploaded = await this.service.uploadPolicyDocument({
        tenantId: req.auth.user.tenantId,
        actorUserId: req.auth.user.id,
        policyPackId: metadata.policyPackId,
        title: metadata.title,
        documentType: metadata.documentType,
        versionLabel: metadata.versionLabel,
        effectiveDate: metadata.effectiveDate,
        fileName: fileEntry.name || 'document',
        mimeType: fileEntry.type || 'application/octet-stream',
        buffer,
      });

      res.status(202).json(uploaded);
    } catch (err) {
      next(err);
    }
  };

  public getVersionStatus = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const versionId = extractUuidParam(req, 'versionId');
      const version = await this.service.getDocumentVersionStatus(
        req.auth.user.tenantId,
        versionId,
      );
      res.status(200).json({ version });
    } catch (err) {
      next(err);
    }
  };

  public listClauses = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) throw new UnauthorizedError('Authentication required');
      const versionId = extractUuidParam(req, 'versionId');
      const items = await this.service.listClauses(req.auth.user.tenantId, versionId);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };
}
