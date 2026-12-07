import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { AnalyticsRiskController } from './controller.js';
import {
  PrismaAnalyticsRepository,
  type AnalyticsAggregatedMetrics,
  type AnalyticsKpiFilter,
  type AnalyticsRepository,
} from './repository.js';
import { createAnalyticsRiskRouter } from './routes.js';
import { AnalyticsRiskService } from './service.js';

export {
  AnalyticsRiskService,
  PrismaAnalyticsRepository,
  type AnalyticsAggregatedMetrics,
  type AnalyticsKpiFilter,
  type AnalyticsRepository,
};

export interface CreateAnalyticsRiskModuleOptions {
  prisma?: PrismaClient;
  repository?: AnalyticsRepository;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireRole' | 'requireTenant'>;
  dbOptions?: TenantDbOptions;
}

export interface AnalyticsRiskModule {
  analyticsRouter: Router;
  service: AnalyticsRiskService;
}

/**
 * Public entrypoint for the `analytics-risk` module (modular monolith boundary).
 */
export function createAnalyticsRiskModule(
  options: CreateAnalyticsRiskModuleOptions,
): AnalyticsRiskModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createAnalyticsRiskModule requires either prisma or repository');
    }
    repository = new PrismaAnalyticsRepository(options.prisma, options.dbOptions);
  }

  const service = new AnalyticsRiskService(repository);
  const controller = new AnalyticsRiskController(service);
  const analyticsRouter = createAnalyticsRiskRouter(controller, options.auth);

  return {
    analyticsRouter,
    service,
  };
}
