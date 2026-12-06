import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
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
import { createOversightAuditRouter } from './routes.js';
import { registerAuditLedgerSubscriber, type AuditSubscriberEventBus } from './subscriber.js';

export {
  LEDGER_CHECKPOINT_INTERVAL,
  LedgerService,
  canonicalJson,
  computeGenesisPrevHash,
  computeLedgerEntryHash,
  computeMerkleRoot,
  redactLedgerPayload,
  registerAuditLedgerSubscriber,
  sha256Hex,
  type LedgerAppendInput,
};

export interface CreateOversightAuditModuleOptions {
  prisma: PrismaClient;
  eventBus: AuditSubscriberEventBus;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  dbOptions?: TenantDbOptions;
  checkpointInterval?: number;
  registerSubscriber?: boolean;
}

export interface OversightAuditModule {
  auditRouter: Router;
  ledgerService: LedgerService;
  unsubscribeAuditSubscriber: (() => void) | null;
}

/**
 * Public entrypoint for the `oversight-audit` module (modular monolith boundary).
 */
export function createOversightAuditModule(
  options: CreateOversightAuditModuleOptions,
): OversightAuditModule {
  const ledgerService = new LedgerService({
    prisma: options.prisma,
    dbOptions: options.dbOptions,
    checkpointInterval: options.checkpointInterval,
  });

  const unsubscribeAuditSubscriber =
    options.registerSubscriber === false
      ? null
      : registerAuditLedgerSubscriber(options.eventBus, ledgerService);

  const controller = new OversightAuditController({
    ledgerService,
    eventBus: options.eventBus,
  });

  const auditRouter = createOversightAuditRouter(controller, options.auth);

  return {
    auditRouter,
    ledgerService,
    unsubscribeAuditSubscriber,
  };
}
