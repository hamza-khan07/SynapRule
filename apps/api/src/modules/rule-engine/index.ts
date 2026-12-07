import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AIGovernanceFacade } from '../ai-governance/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { RuleEngineController } from './controller.js';
import {
  PrismaRuleEngineRepository,
  type ActivateRuleVersionResult,
  type CreateRuleRecordInput,
  type CreateRuleVersionRecordInput,
  type ListRulesFilter,
  type RollbackRuleVersionResult,
  type RuleEngineRepository,
} from './repository.js';
import { createRuleEngineRouter } from './routes.js';
import {
  RuleEngineService,
  type CreateRuleVersionInput,
  type PolicyLookupPort,
} from './service.js';

export {
  PrismaRuleEngineRepository,
  RuleEngineService,
  type ActivateRuleVersionResult,
  type CreateRuleRecordInput,
  type CreateRuleVersionInput,
  type CreateRuleVersionRecordInput,
  type ListRulesFilter,
  type PolicyLookupPort,
  type RollbackRuleVersionResult,
  type RuleEngineRepository,
};

export interface CreateRuleEngineModuleOptions {
  prisma?: PrismaClient;
  repository?: RuleEngineRepository;
  policyLookup: PolicyLookupPort;
  aiGovernance: Pick<AIGovernanceFacade, 'runGovernedCompletion'>;
  eventBus: DomainEventBusPort;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  dbOptions?: TenantDbOptions;
}

export interface RuleEngineModule {
  ruleRouter: Router;
  service: RuleEngineService;
}

/**
 * Public entrypoint for the `rule-engine` module (modular monolith boundary).
 */
export function createRuleEngineModule(options: CreateRuleEngineModuleOptions): RuleEngineModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createRuleEngineModule requires either prisma or repository');
    }
    repository = new PrismaRuleEngineRepository(options.prisma, options.dbOptions);
  }

  const service = new RuleEngineService({
    repository,
    policyLookup: options.policyLookup,
    aiGovernance: options.aiGovernance,
    eventBus: options.eventBus,
  });

  const controller = new RuleEngineController(service);
  const ruleRouter = createRuleEngineRouter(controller, options.auth);

  return {
    ruleRouter,
    service,
  };
}
