import type { PrismaClient } from '@prisma/client';
import type { RequestHandler, Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import { TenancyIdentityController } from './controller.js';
import { createAuthMiddleware, type AuthMiddleware } from './middleware.js';
import { PrismaTenancyIdentityRepository, type TenancyIdentityRepository } from './repository.js';
import { createTenancyIdentityRouter } from './routes.js';
import { TenancyIdentityService, type AuthenticatedPrincipal } from './service.js';
import {
  InMemorySessionStore,
  RedisSessionStore,
  SESSION_COOKIE_NAME,
  type SessionStore,
} from './session-store.js';

export {
  InMemorySessionStore,
  RedisSessionStore,
  SESSION_COOKIE_NAME,
  type AuthenticatedPrincipal,
  type AuthMiddleware,
  type SessionStore,
  type TenancyIdentityRepository,
};

export interface CreateTenancyIdentityModuleOptions {
  prisma?: PrismaClient;
  repository?: TenancyIdentityRepository;
  sessionStore: SessionStore;
  eventBus: DomainEventBusPort;
  jwtSecret: string;
  cookieSecure: boolean;
  sessionInactivityMinutes?: number;
  dbOptions?: TenantDbOptions;
  now?: () => Date;
}

export interface TenancyIdentityModule {
  authRouter: Router;
  meMiddleware: RequestHandler;
  meController: RequestHandler;
  authenticate: AuthMiddleware['authenticate'];
  requireRole: AuthMiddleware['requireRole'];
  service: TenancyIdentityService;
}

/**
 * Public entrypoint for the `tenancy-identity` module (modular monolith boundary).
 */
export function createTenancyIdentityModule(
  options: CreateTenancyIdentityModuleOptions,
): TenancyIdentityModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createTenancyIdentityModule requires either prisma or repository');
    }
    repository = new PrismaTenancyIdentityRepository(options.prisma, options.dbOptions);
  }

  const service = new TenancyIdentityService({
    repository,
    sessionStore: options.sessionStore,
    eventBus: options.eventBus,
    jwtSecret: options.jwtSecret,
    sessionInactivityMinutes: options.sessionInactivityMinutes,
    now: options.now,
  });

  const middleware = createAuthMiddleware({
    service,
    jwtSecret: options.jwtSecret,
  });

  const controller = new TenancyIdentityController({
    service,
    cookieSecure: options.cookieSecure,
  });

  const { authRouter } = createTenancyIdentityRouter(controller, middleware);

  return {
    authRouter,
    meMiddleware: middleware.authenticate,
    meController: controller.me,
    authenticate: middleware.authenticate,
    requireRole: middleware.requireRole,
    service,
  };
}
