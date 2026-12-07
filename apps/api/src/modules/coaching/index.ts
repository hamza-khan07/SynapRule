import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AIGovernanceFacade } from '../ai-governance/index.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { CoachingController } from './controller.js';
import {
  PrismaCoachingRepository,
  type CoachingRepository,
  type OversightFlagRecord,
  type SaveCitationInput,
  type SaveCoachingCheckInput,
  type SaveFlagInput,
} from './repository.js';
import { createCoachingRouters } from './routes.js';
import {
  CoachingService,
  getAdvisoryNotice,
  type AbstentionEscalationHandler,
  type CoachingOversightPort,
  type PolicyRetrievalPort,
  type RuleEvaluationPort,
} from './service.js';

export {
  CoachingService,
  PrismaCoachingRepository,
  getAdvisoryNotice,
  type AbstentionEscalationHandler,
  type CoachingOversightPort,
  type CoachingRepository,
  type OversightFlagRecord,
  type PolicyRetrievalPort,
  type RuleEvaluationPort,
  type SaveCitationInput,
  type SaveCoachingCheckInput,
  type SaveFlagInput,
};

export interface CreateCoachingModuleOptions {
  prisma?: PrismaClient;
  repository?: CoachingRepository;
  ruleEngine: RuleEvaluationPort;
  policyRetrieval: PolicyRetrievalPort;
  aiGovernance: Pick<
    AIGovernanceFacade,
    'maskObject' | 'maskText' | 'embedTexts' | 'retrieveClauses' | 'runGovernedCompletion'
  >;
  eventBus: DomainEventBusPort;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  dbOptions?: TenantDbOptions;
  onAbstentionEscalation?: AbstentionEscalationHandler;
}

export interface CoachingModule {
  checksRouter: Router;
  coachingRouter: Router;
  service: CoachingService;
}

/**
 * Public entrypoint for the `coaching` module (modular monolith boundary).
 */
export function createCoachingModule(options: CreateCoachingModuleOptions): CoachingModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createCoachingModule requires either prisma or repository');
    }
    repository = new PrismaCoachingRepository(options.prisma, options.dbOptions);
  }

  const service = new CoachingService({
    repository,
    ruleEngine: options.ruleEngine,
    policyRetrieval: options.policyRetrieval,
    aiGovernance: options.aiGovernance,
    eventBus: options.eventBus,
    onAbstentionEscalation: options.onAbstentionEscalation,
  });

  const controller = new CoachingController(service);
  const { checksRouter, coachingRouter } = createCoachingRouters(controller, options.auth);

  return {
    checksRouter,
    coachingRouter,
    service,
  };
}
