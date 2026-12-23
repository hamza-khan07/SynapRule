import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { Severity } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { CoachingOversightPort } from '../coaching/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { OversightAuditController } from './controller.js';
import { LedgerService, type LedgerAppendInput } from './ledger.service.js';
import {
  LEDGER_CHECKPOINT_INTERVAL,
  canonicalJson,
  computeGenesisPrevHash,
  computeLedgerEntryHash,
  computeMerkleRoot,
  redactLedgerPayload,
  sha256Hex,
} from './merkle.js';
import {
  DEFAULT_SLA_HOURS_BY_SEVERITY,
  OversightService,
  type SignedVerdictResponse,
} from './oversight.service.js';
import {
  PrismaOversightRepository,
  type CreateEscalationCaseInput,
  type ListEscalationCasesFilter,
  type OversightRepository,
  type RecordSignedVerdictInput,
} from './repository.js';
import { createOversightAuditRouter, createOversightWorkflowRouter } from './routes.js';
import { registerAuditLedgerSubscriber, type AuditSubscriberEventBus } from './subscriber.js';

export {
  DEFAULT_SLA_HOURS_BY_SEVERITY,
  LEDGER_CHECKPOINT_INTERVAL,
  LedgerService,
  OversightService,
  PrismaOversightRepository,
  canonicalJson,
  computeGenesisPrevHash,
  computeLedgerEntryHash,
  computeMerkleRoot,
  redactLedgerPayload,
  registerAuditLedgerSubscriber,
  sha256Hex,
  type CreateEscalationCaseInput,
  type LedgerAppendInput,
  type ListEscalationCasesFilter,
  type OversightRepository,
  type RecordSignedVerdictInput,
  type SignedVerdictResponse,
};

export interface CreateOversightAuditModuleOptions {
  prisma?: PrismaClient;
  ledgerService?: LedgerService;
  eventBus: AuditSubscriberEventBus;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  coachingOversight?: CoachingOversightPort;
  oversightRepository?: OversightRepository;
  slaHoursBySeverity?: Partial<Record<Severity, number>>;
  dbOptions?: TenantDbOptions;
  checkpointInterval?: number;
  registerSubscriber?: boolean;
  now?: () => Date;
}

export interface OversightAuditModule {
  auditRouter: Router;
  oversightRouter: Router;
  ledgerService: LedgerService;
  oversightService?: OversightService;
  unsubscribeAuditSubscriber: (() => void) | null;
}

/**
 * Public entrypoint for the `oversight-audit` module (modular monolith boundary).
 */
export function createOversightAuditModule(
  options: CreateOversightAuditModuleOptions,
): OversightAuditModule {
  let ledgerService = options.ledgerService;
  if (!ledgerService) {
    if (!options.prisma) {
      throw new Error('createOversightAuditModule requires either prisma or ledgerService');
    }
    ledgerService = new LedgerService({
      prisma: options.prisma,
      dbOptions: options.dbOptions,
      checkpointInterval: options.checkpointInterval,
    });
  }

  const unsubscribeAuditSubscriber =
    options.registerSubscriber === false
      ? null
      : registerAuditLedgerSubscriber(options.eventBus, ledgerService);

  let oversightService: OversightService | undefined;
  if (options.coachingOversight) {
    let repository = options.oversightRepository;
    if (!repository) {
      if (!options.prisma) {
        throw new Error(
          'createOversightAuditModule requires either prisma or oversightRepository when coachingOversight is set',
        );
      }
      repository = new PrismaOversightRepository(options.prisma, options.dbOptions);
    }

    oversightService = new OversightService({
      repository,
      coachingOversight: options.coachingOversight,
      eventBus: options.eventBus,
      slaHoursBySeverity: options.slaHoursBySeverity,
      now: options.now,
    });
  }

  const controller = new OversightAuditController({
    ledgerService,
    oversightService,
    eventBus: options.eventBus,
  });

  const auditRouter = createOversightAuditRouter(controller, options.auth);
  const oversightRouter = createOversightWorkflowRouter(controller, options.auth);

  return {
    auditRouter,
    oversightRouter,
    ledgerService,
    oversightService,
    unsubscribeAuditSubscriber,
  };
}
