import { z } from 'zod';
import {
  DocumentFormatSchema,
  DocumentStatusSchema,
  DocumentTypeSchema,
  LanguageSchema,
  SectorType,
  SectorTypeSchema,
} from '../enums/index.js';
import { IsoDateTimeSchema, UuidSchema } from './common.js';

export const CreatePolicyPackRequestSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  sector: SectorTypeSchema.default(SectorType.BANKING),
  version: z.string().trim().min(1).max(32).default('1.0.0'),
});
export type CreatePolicyPackRequest = z.infer<typeof CreatePolicyPackRequestSchema>;

export const PolicyPackDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  name: z.string().min(1),
  description: z.string().nullable(),
  sector: SectorTypeSchema,
  version: z.string().min(1),
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type PolicyPackDto = z.infer<typeof PolicyPackDtoSchema>;

export const UploadPolicyDocumentMetadataSchema = z.object({
  policyPackId: UuidSchema,
  title: z.string().trim().min(2).max(200),
  documentType: DocumentTypeSchema,
  effectiveDate: z.string().date().optional(),
  versionLabel: z.string().trim().min(1).max(32).default('1.0'),
});
export type UploadPolicyDocumentMetadata = z.infer<typeof UploadPolicyDocumentMetadataSchema>;

export const DocumentVersionDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  documentId: UuidSchema,
  versionLabel: z.string().min(1),
  format: DocumentFormatSchema,
  status: DocumentStatusSchema,
  fileSizeBytes: z.number().int().nonnegative(),
  clauseCount: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
  effectiveDate: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type DocumentVersionDto = z.infer<typeof DocumentVersionDtoSchema>;

export const ClauseDtoSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  documentVersionId: UuidSchema,
  sectionNo: z.string().nullable(),
  heading: z.string().nullable(),
  body: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
});
export type ClauseDto = z.infer<typeof ClauseDtoSchema>;

export const PolicySearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  policyPackId: UuidSchema.optional(),
  language: LanguageSchema.optional(),
  topK: z.coerce.number().int().min(1).max(20).default(5),
});
export type PolicySearchRequest = z.infer<typeof PolicySearchRequestSchema>;

export const PolicySearchResultDtoSchema = z.object({
  clauseId: UuidSchema,
  documentId: UuidSchema,
  documentTitle: z.string().min(1),
  sectionNo: z.string().nullable(),
  heading: z.string().nullable(),
  body: z.string().min(1),
  score: z.number().min(0).max(1),
});
export type PolicySearchResultDto = z.infer<typeof PolicySearchResultDtoSchema>;
