import type { PrismaClient } from '@prisma/client';
import type { ConnectionOptions, Worker } from 'bullmq';
import type { Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AIGovernanceFacade } from '../ai-governance/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { PolicyManagementController } from './controller.js';
import {
  BullMqPolicyIngestionQueue,
  InlinePolicyIngestionQueue,
  POLICY_INGESTION_QUEUE,
  createPolicyIngestionWorker,
  type IngestionQueuePort,
  type PolicyIngestionJobPayload,
} from './ingestion.queue.js';
import {
  PrismaPolicyManagementRepository,
  type ClauseDocumentInfo,
  type ClauseWithEmbeddingInput,
  type HybridClauseCandidate,
  type PolicyDocumentSummaryDto,
  type PolicyManagementRepository,
  type UpdatePolicyPackInput,
} from './repository.js';
import { createPolicyManagementRouter } from './routes.js';
import { MAX_POLICY_FILE_BYTES, PolicyManagementService } from './service.js';
import { InMemoryObjectStorage, MinioS3Storage, type ObjectStoragePort } from './storage.js';

export {
  BullMqPolicyIngestionQueue,
  InMemoryObjectStorage,
  InlinePolicyIngestionQueue,
  MAX_POLICY_FILE_BYTES,
  MinioS3Storage,
  POLICY_INGESTION_QUEUE,
  PolicyManagementService,
  PrismaPolicyManagementRepository,
  type ClauseDocumentInfo,
  type ClauseWithEmbeddingInput,
  type HybridClauseCandidate,
  type IngestionQueuePort,
  type ObjectStoragePort,
  type PolicyDocumentSummaryDto,
  type PolicyIngestionJobPayload,
  type PolicyManagementRepository,
  type UpdatePolicyPackInput,
};

export interface CreatePolicyManagementModuleOptions {
  prisma?: PrismaClient;
  repository?: PolicyManagementRepository;
  storage: ObjectStoragePort;
  ingestionQueue: IngestionQueuePort;
  redisConnection?: ConnectionOptions;
  aiGovernance: Pick<AIGovernanceFacade, 'parseDocument' | 'embedTexts'>;
  eventBus: DomainEventBusPort;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  dbOptions?: TenantDbOptions;
}

export interface PolicyManagementModule {
  policyRouter: Router;
  service: PolicyManagementService;
  startWorker: () => Worker<PolicyIngestionJobPayload>;
}

/**
 * Public entrypoint for the `policy-management` module (modular monolith boundary).
 */
export function createPolicyManagementModule(
  options: CreatePolicyManagementModuleOptions,
): PolicyManagementModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createPolicyManagementModule requires either prisma or repository');
    }
    repository = new PrismaPolicyManagementRepository(options.prisma, options.dbOptions);
  }

  const service = new PolicyManagementService({
    repository,
    storage: options.storage,
    ingestionQueue: options.ingestionQueue,
    aiGovernance: options.aiGovernance,
    eventBus: options.eventBus,
  });

  const controller = new PolicyManagementController(service);
  const policyRouter = createPolicyManagementRouter(controller, options.auth);

  const startWorker = () => {
    if (!options.redisConnection) {
      throw new Error('redisConnection is required to start the BullMQ ingestion worker');
    }
    return createPolicyIngestionWorker(options.redisConnection, (payload) =>
      service.processIngestionJob(payload),
    );
  };

  return {
    policyRouter,
    service,
    startWorker,
  };
}
