import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DocumentFormat,
  DocumentStatus,
  DocumentType,
  DomainEventTypes,
  Language,
  RoleName,
  SectorType,
  TenantStatus,
  type ClauseDto,
  type CreatePolicyPackRequest,
  type DocumentVersionDto,
  type DomainEvent,
  type PolicyPackDto,
} from '@synaprule/shared';
import { createApp } from '../../src/app.js';
import type { AIGovernanceFacade } from '../../src/modules/ai-governance/index.js';
import {
  InMemoryObjectStorage,
  InlinePolicyIngestionQueue,
  MAX_POLICY_FILE_BYTES,
  MinioS3Storage,
  createPolicyManagementModule,
  type ClauseWithEmbeddingInput,
  type CreateUploadedDocumentInput,
  type DocumentVersionWithObjectKey,
  type PolicyDocumentSummaryDto,
  type PolicyManagementRepository,
  type UpdatePolicyPackInput,
} from '../../src/modules/policy-management/index.js';
import {
  InMemorySessionStore,
  createTenancyIdentityModule,
} from '../../src/modules/tenancy-identity/index.js';
import type {
  ActiveAuthUserRecord,
  AuthLookupUserRow,
  TenancyIdentityRepository,
} from '../../src/modules/tenancy-identity/repository.js';
import { ConflictError } from '../../src/shared/errors/app-error.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '33333333-3333-4333-8333-333333333333';
const PASSWORD = 'ChangeMePolicy!123';

class InMemoryPolicyRepository implements PolicyManagementRepository {
  public readonly packs = new Map<string, PolicyPackDto>();
  public readonly documents = new Map<
    string,
    {
      id: string;
      tenantId: string;
      policyPackId: string;
      title: string;
      documentType: DocumentType;
    }
  >();
  public readonly versions = new Map<string, DocumentVersionWithObjectKey>();
  public readonly clausesByVersion = new Map<string, Array<ClauseDto & { embedding: number[] }>>();
  public readonly citedDocumentIds = new Set<string>();

  public async listPolicyPacks(tenantId: string): Promise<PolicyPackDto[]> {
    return Array.from(this.packs.values()).filter((p) => p.tenantId === tenantId);
  }

  public async getPolicyPackById(
    tenantId: string,
    policyPackId: string,
  ): Promise<PolicyPackDto | null> {
    const pack = this.packs.get(policyPackId);
    return pack && pack.tenantId === tenantId ? pack : null;
  }

  public async createPolicyPack(
    tenantId: string,
    input: CreatePolicyPackRequest,
  ): Promise<PolicyPackDto> {
    const duplicate = Array.from(this.packs.values()).some(
      (p) => p.tenantId === tenantId && p.name === input.name && p.version === input.version,
    );
    if (duplicate) {
      throw new ConflictError('A policy pack with this name and version already exists');
    }

    const now = new Date().toISOString();
    const pack: PolicyPackDto = {
      id: crypto.randomUUID(),
      tenantId,
      name: input.name,
      description: input.description ?? null,
      sector: input.sector,
      version: input.version,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.packs.set(pack.id, pack);
    return pack;
  }

  public async updatePolicyPack(
    tenantId: string,
    policyPackId: string,
    input: UpdatePolicyPackInput,
  ): Promise<PolicyPackDto | null> {
    const existing = await this.getPolicyPackById(tenantId, policyPackId);
    if (!existing) return null;
    const updated: PolicyPackDto = {
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.sector !== undefined ? { sector: input.sector } : {}),
      ...(input.version !== undefined ? { version: input.version } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.packs.set(policyPackId, updated);
    return updated;
  }

  public async deletePolicyPack(tenantId: string, policyPackId: string): Promise<boolean> {
    const existing = await this.getPolicyPackById(tenantId, policyPackId);
    if (!existing) return false;
    return this.packs.delete(policyPackId);
  }

  public async deleteDocument(
    tenantId: string,
    documentId: string,
  ): Promise<{ deleted: boolean; objectKeys: string[] }> {
    const existing = this.documents.get(documentId);
    if (!existing || existing.tenantId !== tenantId) {
      return { deleted: false, objectKeys: [] };
    }
    if (this.citedDocumentIds.has(documentId)) {
      this.citedDocumentIds.delete(documentId);
    }

    const versions = Array.from(this.versions.values()).filter((v) => v.documentId === documentId);
    const objectKeys = versions.map((v) => v.objectKey).filter(Boolean);
    for (const version of versions) {
      this.clausesByVersion.delete(version.id);
      this.versions.delete(version.id);
    }
    this.documents.delete(documentId);
    return { deleted: true, objectKeys };
  }

  public async createUploadedDocumentVersion(
    input: CreateUploadedDocumentInput,
  ): Promise<{ documentId: string; version: DocumentVersionWithObjectKey }> {
    let doc = Array.from(this.documents.values()).find(
      (d) =>
        d.tenantId === input.tenantId &&
        d.policyPackId === input.policyPackId &&
        d.title === input.title,
    );

    if (!doc) {
      doc = {
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        policyPackId: input.policyPackId,
        title: input.title,
        documentType: input.documentType,
      };
      this.documents.set(doc.id, doc);
    }

    const now = new Date().toISOString();
    const version: DocumentVersionWithObjectKey = {
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      documentId: doc.id,
      versionLabel: input.versionLabel,
      format: input.format,
      status: DocumentStatus.UPLOADED,
      objectKey: input.objectKey,
      fileSizeBytes: input.fileSizeBytes,
      clauseCount: 0,
      errorMessage: null,
      effectiveDate: input.effectiveDate ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.versions.set(version.id, version);
    return { documentId: doc.id, version };
  }

  public async listDocumentsByPack(
    tenantId: string,
    policyPackId: string,
  ): Promise<PolicyDocumentSummaryDto[]> {
    return Array.from(this.documents.values())
      .filter((d) => d.tenantId === tenantId && d.policyPackId === policyPackId)
      .map((d) => ({
        ...d,
        versions: Array.from(this.versions.values()).filter((v) => v.documentId === d.id),
      }));
  }

  public async getDocumentVersion(
    tenantId: string,
    versionId: string,
  ): Promise<DocumentVersionWithObjectKey | null> {
    const version = this.versions.get(versionId);
    return version && version.tenantId === tenantId ? version : null;
  }

  public async updateDocumentVersionStatus(
    tenantId: string,
    versionId: string,
    update: { status: DocumentStatus; clauseCount?: number; errorMessage?: string | null },
  ): Promise<DocumentVersionDto | null> {
    const existing = await this.getDocumentVersion(tenantId, versionId);
    if (!existing) return null;
    const updated: DocumentVersionWithObjectKey = {
      ...existing,
      status: update.status,
      ...(update.clauseCount !== undefined ? { clauseCount: update.clauseCount } : {}),
      ...(update.errorMessage !== undefined ? { errorMessage: update.errorMessage } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.versions.set(versionId, updated);
    return updated;
  }

  public async saveClausesWithEmbeddings(
    tenantId: string,
    documentVersionId: string,
    clauses: ReadonlyArray<ClauseWithEmbeddingInput>,
  ): Promise<number> {
    const stored = clauses.map((c) => ({
      id: crypto.randomUUID(),
      tenantId,
      documentVersionId,
      sectionNo: c.sectionNo,
      heading: c.heading,
      body: c.body,
      orderIndex: c.orderIndex,
      embedding: c.embedding,
    }));
    this.clausesByVersion.set(documentVersionId, stored);
    return stored.length;
  }

  public async listClausesByVersion(
    tenantId: string,
    documentVersionId: string,
  ): Promise<ClauseDto[]> {
    return (this.clausesByVersion.get(documentVersionId) ?? [])
      .filter((c) => c.tenantId === tenantId)
      .map(({ embedding: _embedding, ...rest }) => rest);
  }
}

describe('policy-management CRUD, MinIO upload, BullMQ ingestion & status tracking', () => {
  let repo: InMemoryPolicyRepository;
  let storage: InMemoryObjectStorage;
  let eventBus: DomainEventBus;
  let emittedEvents: DomainEvent[];
  let parseDocumentMock: ReturnType<typeof vi.fn>;
  let embedTextsMock: ReturnType<typeof vi.fn>;
  let passwordHash: string;

  beforeEach(async () => {
    passwordHash = await bcrypt.hash(PASSWORD, 4);
    repo = new InMemoryPolicyRepository();
    storage = new InMemoryObjectStorage();
    eventBus = new DomainEventBus();
    emittedEvents = [];
    eventBus.subscribeAll((ev) => {
      emittedEvents.push(ev);
    });

    parseDocumentMock = vi.fn(async () => ({
      filename: 'aml-2026.pdf',
      contentType: 'pdf' as const,
      pageCount: 1,
      clauseCount: 2,
      clauses: [
        {
          sectionNo: '1.1',
          heading: 'KYC Verification',
          body: 'Verify valid CNIC before onboarding a customer.',
          orderIndex: 1,
        },
        {
          sectionNo: '1.2',
          heading: 'Cash Deposit Threshold',
          body: 'Collect source of funds for cash deposits exceeding PKR 2,000,000.',
          orderIndex: 2,
        },
      ],
    }));

    embedTextsMock = vi.fn(async (input: { texts: string[]; mode: string }) => ({
      model: 'intfloat/multilingual-e5-small',
      dimension: 384,
      count: input.texts.length,
      embeddings: input.texts.map(() => Array.from({ length: 384 }, () => 0.02)),
    }));
  });

  function buildTestApp(autoRunJob = true) {
    const users = [
      { id: ADMIN_ID, email: 'admin@bank.local', role: RoleName.TENANT_ADMIN },
      { id: AGENT_ID, email: 'agent@bank.local', role: RoleName.FRONTLINE_AGENT },
    ];

    const authRepo: TenancyIdentityRepository = {
      lookupUserByEmail: async (email): Promise<AuthLookupUserRow | null> => {
        const u = users.find((x) => x.email === email.toLowerCase());
        if (!u) return null;
        return {
          id: u.id,
          tenantId: TENANT_ID,
          tenantSlug: 'demo-bank',
          tenantStatus: TenantStatus.ACTIVE,
          roleName: u.role,
          email: u.email,
          passwordHash,
          isActive: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
          tokenVersion: 0,
        };
      },
      recordFailedLoginAttempt: async () => {},
      resetLoginFailures: async () => {},
      getActiveUserById: async (_tid, uid): Promise<ActiveAuthUserRecord | null> => {
        const u = users.find((x) => x.id === uid);
        if (!u) return null;
        return {
          id: u.id,
          tenantId: TENANT_ID,
          tenantSlug: 'demo-bank',
          tenantStatus: TenantStatus.ACTIVE,
          email: u.email,
          fullName: u.role,
          role: u.role,
          teamId: null,
          language: Language.EN,
          tokenVersion: 0,
          isActive: true,
        };
      },
      listTenants: async () => [],
      getTenantById: async () => null,
      createTenantWithAdmin: async () => {
        throw new Error('unused');
      },
      updateTenantStatus: async () => null,
      listUsersByTenant: async () => [],
    };

    const tenancyIdentity = createTenancyIdentityModule({
      repository: authRepo,
      sessionStore: new InMemorySessionStore(),
      eventBus,
      jwtSecret: 'policy-mgmt-test-secret-must-be-at-least-32-chars',
      cookieSecure: false,
    });

    let policyModuleRef: ReturnType<typeof createPolicyManagementModule> | null = null;
    const ingestionQueue = new InlinePolicyIngestionQueue(
      autoRunJob
        ? async (payload) => {
            await policyModuleRef!.service.processIngestionJob(payload);
          }
        : undefined,
    );

    const aiGovernance = {
      parseDocument: parseDocumentMock,
      embedTexts: embedTextsMock,
    } as unknown as Pick<AIGovernanceFacade, 'parseDocument' | 'embedTexts'>;

    const policyManagement = createPolicyManagementModule({
      repository: repo,
      storage,
      ingestionQueue,
      aiGovernance,
      eventBus,
      auth: tenancyIdentity,
    });
    policyModuleRef = policyManagement;

    const app = createApp({ tenancyIdentity, policyManagement });
    return { app, ingestionQueue, policyManagement };
  }

  it('signs MinIO S3 requests with AWS SigV4 and initializes missing bucket', async () => {
    const calls: Array<{ method: string; url: string; auth?: string }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, url, auth: headers.authorization });

      if (method === 'HEAD') return new Response(null, { status: 404 });
      if (method === 'PUT' && url.endsWith('/synaprule-artifacts')) {
        return new Response(null, { status: 200 });
      }
      if (method === 'PUT') return new Response(null, { status: 200 });
      if (method === 'GET') return new Response(Buffer.from('%PDF-1.4 sample'), { status: 200 });
      return new Response(null, { status: 404 });
    });

    const s3 = new MinioS3Storage({
      endpoint: 'http://minio.internal:9000',
      accessKey: 'minioadmin',
      secretKey: 'changeme_minio',
      bucket: 'synaprule-artifacts',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await s3.putObject({
      key: 'tenants/demo/aml.pdf',
      body: Buffer.from('%PDF-1.4 sample'),
      contentType: 'application/pdf',
    });

    const data = await s3.getObject('tenants/demo/aml.pdf');
    expect(data.toString('ascii')).toBe('%PDF-1.4 sample');
    expect(calls.map((c) => c.method)).toEqual(['HEAD', 'PUT', 'PUT', 'GET']);
    expect(calls[2]?.auth).toContain('AWS4-HMAC-SHA256');
  });

  it('supports Policy Pack CRUD with RBAC enforcement', async () => {
    const { app } = buildTestApp();

    const admin = request.agent(app);
    await admin.post('/api/v1/auth/login').send({ email: 'admin@bank.local', password: PASSWORD });

    const createRes = await admin.post('/api/v1/policies/packs').send({
      name: 'Banking AML Pack',
      description: 'Core AML/KYC policy documents',
      sector: SectorType.BANKING,
      version: '1.0.0',
    });
    expect(createRes.status).toBe(201);
    const packId = createRes.body.pack.id as string;

    const listRes = await admin.get('/api/v1/policies/packs');
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);

    const patchRes = await admin.patch(`/api/v1/policies/packs/${packId}`).send({
      description: 'Updated AML pack',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.pack.description).toBe('Updated AML pack');

    // Frontline agent can read packs but cannot mutate
    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({ email: 'agent@bank.local', password: PASSWORD });
    expect((await agent.get(`/api/v1/policies/packs/${packId}`)).status).toBe(200);
    expect((await agent.delete(`/api/v1/policies/packs/${packId}`)).status).toBe(403);

    expect((await admin.delete(`/api/v1/policies/packs/${packId}`)).status).toBe(204);
    expect((await admin.get(`/api/v1/policies/packs/${packId}`)).status).toBe(404);
  });

  it('uploads PDF/DOCX to MinIO, runs ingestion (parse -> embed "passage" -> save vectors), and tracks Indexed status', async () => {
    const { app, ingestionQueue } = buildTestApp(true);

    const admin = request.agent(app);
    await admin.post('/api/v1/auth/login').send({ email: 'admin@bank.local', password: PASSWORD });

    const packRes = await admin.post('/api/v1/policies/packs').send({
      name: 'AML Policy Pack',
      sector: SectorType.BANKING,
    });
    const packId = packRes.body.pack.id as string;

    const pdfUploadRes = await admin
      .post('/api/v1/policies/documents/upload')
      .field('policyPackId', packId)
      .field('title', 'AML Circular 2026')
      .field('documentType', DocumentType.CIRCULAR)
      .field('versionLabel', '1.0')
      .attach('file', Buffer.from('%PDF-1.4 synthetic policy document'), {
        filename: 'aml-2026.pdf',
        contentType: 'application/pdf',
      });

    expect(pdfUploadRes.status).toBe(202);
    const versionId = pdfUploadRes.body.version.id as string;
    const objectKey = pdfUploadRes.body.version.objectKey as string;

    expect(storage.hasObject(objectKey)).toBe(true);
    expect(ingestionQueue.enqueued).toHaveLength(1);

    // AIGovernance parseDocument must receive buffer and fileName from MinIO/ObjectStorage
    expect(parseDocumentMock).toHaveBeenCalledWith({
      tenantId: TENANT_ID,
      fileName: expect.stringMatching(/\.pdf$/),
      format: DocumentFormat.PDF,
      buffer: Buffer.from('%PDF-1.4 synthetic policy document'),
    });

    // AIGovernance embedTexts must be invoked with mode='passage'
    expect(embedTextsMock).toHaveBeenCalledWith({
      tenantId: TENANT_ID,
      texts: [
        '1.1 KYC Verification\nVerify valid CNIC before onboarding a customer.',
        '1.2 Cash Deposit Threshold\nCollect source of funds for cash deposits exceeding PKR 2,000,000.',
      ],
      mode: 'passage',
    });

    // Status is INDEXED with clauseCount=2
    const statusRes = await admin.get(`/api/v1/policies/documents/versions/${versionId}/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.version).toMatchObject({
      status: DocumentStatus.INDEXED,
      clauseCount: 2,
      errorMessage: null,
    });

    // Clauses and 384-dim embeddings persisted
    const clausesRes = await admin.get(`/api/v1/policies/documents/versions/${versionId}/clauses`);
    expect(clausesRes.status).toBe(200);
    expect(clausesRes.body.items).toHaveLength(2);
    expect(repo.clausesByVersion.get(versionId)?.[0]?.embedding).toHaveLength(384);

    // DOCX upload also supported
    const docxUploadRes = await admin
      .post('/api/v1/policies/documents/upload')
      .field('policyPackId', packId)
      .field('title', 'Branch SOP')
      .field('documentType', DocumentType.SOP)
      .attach('file', Buffer.from('PK\x03\x04 synthetic docx archive'), {
        filename: 'branch-sop.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(docxUploadRes.status).toBe(202);
    expect(docxUploadRes.body.version.format).toBe(DocumentFormat.DOCX);

    expect(emittedEvents.map((e) => e.type)).toContain(DomainEventTypes.POLICY_DOCUMENT_UPLOADED);
    expect(emittedEvents.map((e) => e.type)).toContain(DomainEventTypes.POLICY_DOCUMENT_INDEXED);
  });

  it('rejects oversized (>50 MB) or invalid files and marks FAILED + errorMessage when AI ingestion fails', async () => {
    const { app, ingestionQueue, policyManagement } = buildTestApp(false);

    const admin = request.agent(app);
    await admin.post('/api/v1/auth/login').send({ email: 'admin@bank.local', password: PASSWORD });

    const packRes = await admin.post('/api/v1/policies/packs').send({
      name: 'Error Test Pack',
      sector: SectorType.BANKING,
    });
    const packId = packRes.body.pack.id as string;

    // Invalid file extension/header rejected
    const badFileRes = await admin
      .post('/api/v1/policies/documents/upload')
      .field('policyPackId', packId)
      .field('title', 'Bad File')
      .field('documentType', DocumentType.POLICY)
      .attach('file', Buffer.from('not a pdf'), {
        filename: 'script.txt',
        contentType: 'text/plain',
      });
    expect(badFileRes.status).toBe(400);
    expect(badFileRes.body.error.code).toBe('UNSUPPORTED_FILE_FORMAT');

    // >50 MB rejected at service level without allocating massive HTTP request body
    const oversizedBuf = Buffer.alloc(MAX_POLICY_FILE_BYTES + 1, 0x25);
    await expect(
      policyManagement.service.uploadPolicyDocument({
        tenantId: TENANT_ID,
        actorUserId: ADMIN_ID,
        policyPackId: packId,
        title: 'Oversized',
        documentType: DocumentType.POLICY,
        versionLabel: '1.0',
        fileName: 'huge.pdf',
        mimeType: 'application/pdf',
        buffer: oversizedBuf,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'FILE_TOO_LARGE',
    });

    // Valid upload stays UPLOADED until worker runs; worker failure sets FAILED + errorMessage
    const uploadRes = await admin
      .post('/api/v1/policies/documents/upload')
      .field('policyPackId', packId)
      .field('title', 'Corrupt Parse Policy')
      .field('documentType', DocumentType.POLICY)
      .attach('file', Buffer.from('%PDF-1.4 corrupt body'), {
        filename: 'corrupt.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(202);
    const versionId = uploadRes.body.version.id as string;

    expect(
      (await admin.get(`/api/v1/policies/documents/versions/${versionId}/status`)).body.version
        .status,
    ).toBe(DocumentStatus.UPLOADED);

    parseDocumentMock.mockRejectedValueOnce(new Error('AI service /parse failed with status 500'));
    await expect(
      policyManagement.service.processIngestionJob(ingestionQueue.enqueued[0]!),
    ).rejects.toThrow(/AI service \/parse failed/);

    const failedStatus = await admin.get(`/api/v1/policies/documents/versions/${versionId}/status`);
    expect(failedStatus.status).toBe(200);
    expect(failedStatus.body.version).toMatchObject({
      status: DocumentStatus.FAILED,
      errorMessage: 'AI service /parse failed with status 500',
    });
    expect(emittedEvents.map((e) => e.type)).toContain(DomainEventTypes.POLICY_DOCUMENT_FAILED);
  });

  it('deletes a policy document and its storage objects, and guards citations and RBAC', async () => {
    const { app } = buildTestApp();
    const admin = request.agent(app);
    await admin.post('/api/v1/auth/login').send({ email: 'admin@bank.local', password: PASSWORD });

    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({ email: 'agent@bank.local', password: PASSWORD });

    const packRes = await admin
      .post('/api/v1/policies/packs')
      .send({ name: 'KYC Pack', sector: SectorType.BANKING, version: '1.0.0' });
    const packId = packRes.body.pack.id as string;

    const uploadRes = await admin
      .post('/api/v1/policies/documents/upload')
      .field('policyPackId', packId)
      .field('title', 'Duplicate SOP')
      .field('documentType', DocumentType.SOP)
      .attach('file', Buffer.from('%PDF-1.4 sample policy body'), {
        filename: 'duplicate-sop.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(202);
    const documentId = uploadRes.body.documentId as string;
    const versionId = uploadRes.body.version.id as string;
    const storedVersion = repo.versions.get(versionId);
    expect(storedVersion?.objectKey).toBeTruthy();

    // Non-admin receives 403
    const forbidden = await agent.delete(`/api/v1/policies/documents/${documentId}`);
    expect(forbidden.status).toBe(403);

    // Cited document can also be deleted (citations are cleaned up)
    repo.citedDocumentIds.add(documentId);

    // Admin deletes document -> 204, removed from DB and storage
    const deleteRes = await admin.delete(`/api/v1/policies/documents/${documentId}`);
    expect(deleteRes.status).toBe(204);
    expect(repo.citedDocumentIds.has(documentId)).toBe(false);

    const docsAfter = await admin.get(`/api/v1/policies/packs/${packId}/documents`);
    expect(docsAfter.status).toBe(200);
    expect(docsAfter.body.items).toHaveLength(0);

    await expect(storage.getObject(storedVersion!.objectKey)).rejects.toThrow(/Object not found/);

    // Deleting again returns 404
    const notFoundRes = await admin.delete(`/api/v1/policies/documents/${documentId}`);
    expect(notFoundRes.status).toBe(404);
  });
});
