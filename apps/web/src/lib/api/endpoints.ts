/**
 * Typed wrappers around the SynapRule Core API (`apps/api`, `/api/v1`).
 *
 * Every function here maps 1:1 to an endpoint that exists in `apps/api/src/modules/*`.
 * Do not add wrappers for endpoints that are not implemented server-side; use the
 * clearly separated preview data in `src/lib/preview/*` instead and record the gap in
 * `docs/ADMIN_CONSOLE.md`.
 */
import type {
  AnalyticsKpiQuery,
  AnalyticsKpiResponse,
  AskPolicyRequest,
  AskPolicyResponse,
  CaseStatus,
  CoachingCheckResponse,
  EscalationCaseDto,
  OverrideFlagResponse,
  SubmitCoachingCheckRequest,
  SubmitVerdictRequest,
  VerdictDto,
  VerifyLedgerResponse,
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

function queryString(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') qs.set(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const analyticsApi = {
  kpis: (query: AnalyticsKpiQuery = {}) =>
    apiClient.get<AnalyticsKpiResponse>(`${V1}/analytics/kpis${queryString({ ...query })}`),
  health: () => apiClient.get<HealthResponse>(`${V1}/health`),
};

/* ----------------------------------------------------------------------------
 * Coaching — FR-5.1, FR-5.4, FR-5.6, FR-5.7, UC-09, UC-12
 * ------------------------------------------------------------------------- */

export const coachingApi = {
  submitCheck: (body: SubmitCoachingCheckRequest) =>
    apiClient.post<CoachingCheckResponse, SubmitCoachingCheckRequest>(`${V1}/checks`, body),
  getCheck: (checkId: string) => apiClient.get<CoachingCheckResponse>(`${V1}/checks/${checkId}`),
  ask: (body: AskPolicyRequest) =>
    apiClient.post<AskPolicyResponse, AskPolicyRequest>(`${V1}/coaching/ask`, body),
};

/* ----------------------------------------------------------------------------
 * Oversight — FR-7.4, FR-7.5, FR-7.7, UC-11, UC-14
 * ------------------------------------------------------------------------- */

export interface SignedVerdictResponse {
  escalationCase: EscalationCaseDto;
  verdict: VerdictDto;
  signatureDigest: string;
}

export const oversightApi = {
  overrideFlag: (flagId: string, justification: string) =>
    apiClient.post<OverrideFlagResponse, { justification: string }>(
      `${V1}/oversight/flags/${flagId}/override`,
      { justification },
    ),
  listCases: (filters: { status?: CaseStatus; severity?: Severity } = {}) =>
    apiClient
      .get<{ cases: EscalationCaseDto[] }>(`${V1}/oversight/cases${queryString(filters)}`)
      .then((r) => r.cases),
  getCase: (caseId: string) =>
    apiClient
      .get<{ escalationCase: EscalationCaseDto }>(`${V1}/oversight/cases/${caseId}`)
      .then((r) => r.escalationCase),
  submitVerdict: (caseId: string, body: SubmitVerdictRequest) =>
    apiClient.post<SignedVerdictResponse, SubmitVerdictRequest>(
      `${V1}/oversight/cases/${caseId}/verdict`,
      body,
    ),
};

/* ----------------------------------------------------------------------------
 * Audit ledger — FR-7.1, FR-7.2, UC-18
 * ------------------------------------------------------------------------- */

export const auditApi = {
  verify: (range: { fromSeq?: number; toSeq?: number } = {}) =>
    apiClient.get<VerifyLedgerResponse>(`${V1}/audit/ledger/verify${queryString(range)}`),
};
