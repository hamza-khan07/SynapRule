/**
 * Typed wrappers around the SynapRule Core API (`apps/api`, `/api/v1`).
 *
 * Every function here maps 1:1 to an endpoint that exists in `apps/api/src/modules/*`.
 * Do not add wrappers for endpoints that are not implemented server-side; use the
 * clearly separated preview data in `src/lib/preview/*` instead and record the gap in
 * `docs/ADMIN_CONSOLE.md`.
 */
import type {
  AnalyticsKpiResponse,
  ClauseDto,
  CompileNaturalLanguageRuleRequest,
  CompileNaturalLanguageRuleResponse,
  CreatePolicyPackRequest,
  CreateRuleRequest,
  CreateTenantRequest,
  DocumentType,
  DocumentVersionDto,
  JsonLogicRule,
  PolicyPackDto,
  RuleDto,
  RuleStatus,
  RuleVersionDto,
  Severity,
  TenantDto,
  UserDto,
} from '@synaprule/shared';
import { apiClient, apiUpload } from '../api-client';

const V1 = '/api/v1';

/* ----------------------------------------------------------------------------
 * Tenancy (Platform Super Admin) — FR-3.1, UC-02
 * ------------------------------------------------------------------------- */

export interface CreateTenantResponse {
  tenant: TenantDto;
  adminUser: UserDto;
}

export const tenantsApi = {
  list: () => apiClient.get<{ items: TenantDto[] }>(`${V1}/tenants`).then((r) => r.items),
  get: (tenantId: string) =>
    apiClient.get<{ tenant: TenantDto }>(`${V1}/tenants/${tenantId}`).then((r) => r.tenant),
  create: (body: CreateTenantRequest) =>
    apiClient.post<CreateTenantResponse, CreateTenantRequest>(`${V1}/tenants`, body),
  suspend: (tenantId: string, reason?: string) =>
    apiClient
      .post<{ tenant: TenantDto }>(`${V1}/tenants/${tenantId}/suspend`, reason ? { reason } : {})
      .then((r) => r.tenant),
  reactivate: (tenantId: string, reason?: string) =>
    apiClient
      .post<{ tenant: TenantDto }>(`${V1}/tenants/${tenantId}/reactivate`, reason ? { reason } : {})
      .then((r) => r.tenant),
};

/* ----------------------------------------------------------------------------
 * Users — tenant-scoped listing only (TENANT_ADMIN / COMPLIANCE_OFFICER / MANAGER)
 * ------------------------------------------------------------------------- */

export const usersApi = {
  list: () => apiClient.get<{ items: UserDto[] }>(`${V1}/users`).then((r) => r.items),
};

/* ----------------------------------------------------------------------------
 * Policy management — FR-1.1, FR-1.8, UC-05
 * ------------------------------------------------------------------------- */

export interface PolicyDocumentSummaryDto {
  id: string;
  tenantId: string;
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versions: DocumentVersionDto[];
}

export interface UploadPolicyDocumentInput {
  file: File;
  policyPackId: string;
  title: string;
  documentType: DocumentType;
  versionLabel?: string;
  effectiveDate?: string;
}

export interface UploadPolicyDocumentResponse {
  documentId: string;
  version: DocumentVersionDto;
}

export const policiesApi = {
  listPacks: () =>
    apiClient.get<{ items: PolicyPackDto[] }>(`${V1}/policies/packs`).then((r) => r.items),
  createPack: (body: CreatePolicyPackRequest) =>
    apiClient
      .post<{ pack: PolicyPackDto }, CreatePolicyPackRequest>(`${V1}/policies/packs`, body)
      .then((r) => r.pack),
  listDocuments: (packId: string) =>
    apiClient
      .get<{ items: PolicyDocumentSummaryDto[] }>(`${V1}/policies/packs/${packId}/documents`)
      .then((r) => r.items),
  getVersionStatus: (versionId: string) =>
    apiClient
      .get<{ version: DocumentVersionDto }>(`${V1}/policies/documents/versions/${versionId}/status`)
      .then((r) => r.version),
  listClauses: (versionId: string) =>
    apiClient
      .get<{ items: ClauseDto[] }>(`${V1}/policies/documents/versions/${versionId}/clauses`)
      .then((r) => r.items),
  upload: (
    input: UploadPolicyDocumentInput,
    options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
  ) => {
    const form = new FormData();
    form.append('policyPackId', input.policyPackId);
    form.append('title', input.title);
    form.append('documentType', input.documentType);
    if (input.versionLabel) form.append('versionLabel', input.versionLabel);
    if (input.effectiveDate) form.append('effectiveDate', input.effectiveDate);
    form.append('file', input.file, input.file.name);
    return apiUpload<UploadPolicyDocumentResponse>(`${V1}/policies/documents/upload`, form, options);
  },
};

/* ----------------------------------------------------------------------------
 * Rule engine — FR-3.5 .. FR-3.7, UC-07, UC-08
 * ------------------------------------------------------------------------- */

export interface CreateRuleVersionBody {
  name?: string;
  description?: string | null;
  taskType?: string;
  severity: Severity;
  nonOverridable: boolean;
  message: string;
  logic: JsonLogicRule;
  citedClauseIds: string[];
}

export const rulesApi = {
  list: (filters: { policyPackId?: string; status?: RuleStatus; taskType?: string } = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    const qs = params.toString();
    return apiClient.get<{ rules: RuleDto[] }>(`${V1}/rules${qs ? `?${qs}` : ''}`).then((r) => r.rules);
  },
  get: (ruleId: string) => apiClient.get<{ rule: RuleDto }>(`${V1}/rules/${ruleId}`).then((r) => r.rule),
  create: (body: CreateRuleRequest) =>
    apiClient.post<{ rule: RuleDto }, CreateRuleRequest>(`${V1}/rules`, body).then((r) => r.rule),
  createVersion: (ruleId: string, body: CreateRuleVersionBody) =>
    apiClient
      .post<{ rule: RuleDto }, CreateRuleVersionBody>(`${V1}/rules/${ruleId}/versions`, body)
      .then((r) => r.rule),
  listVersions: (ruleId: string) =>
    apiClient
      .get<{ versions: RuleVersionDto[] }>(`${V1}/rules/${ruleId}/versions`)
      .then((r) => r.versions),
  activate: (ruleId: string, versionId: string) =>
    apiClient
      .post<{ rule: RuleDto }>(`${V1}/rules/${ruleId}/versions/${versionId}/activate`, {})
      .then((r) => r.rule),
  rollback: (ruleId: string, targetVersionId: string, reason?: string) =>
    apiClient
      .post<{ rule: RuleDto }>(`${V1}/rules/${ruleId}/rollback`, {
        targetVersionId,
        ...(reason ? { reason } : {}),
      })
      .then((r) => r.rule),
  remove: (ruleId: string) => apiClient.delete<void>(`${V1}/rules/${ruleId}`),
  compile: (body: CompileNaturalLanguageRuleRequest) =>
    apiClient.post<CompileNaturalLanguageRuleResponse, CompileNaturalLanguageRuleRequest>(
      `${V1}/rules/compile`,
      body,
    ),
};

/* ----------------------------------------------------------------------------
 * Analytics & platform health
 * ------------------------------------------------------------------------- */

export interface HealthResponse {
  status: string;
  service: string;
  database: string;
  timestamp: string;
}

export const analyticsApi = {
  kpis: () => apiClient.get<AnalyticsKpiResponse>(`${V1}/analytics/kpis`),
  health: () => apiClient.get<HealthResponse>(`${V1}/health`),
};
