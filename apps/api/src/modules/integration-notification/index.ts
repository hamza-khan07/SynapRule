import type { PrismaClient } from '@prisma/client';
import type { Router } from 'express';
import type { DomainEventBusPort } from '@synaprule/shared';
import type { TenantDbOptions } from '../../shared/db/prisma.js';
import type { AuthMiddleware } from '../tenancy-identity/index.js';
import { NotificationController } from './controller.js';
import {
  PrismaNotificationRepository,
  type CreateNotificationsInput,
  type NotificationListResult,
  type NotificationRepository,
} from './repository.js';
import { createNotificationsRouter } from './routes.js';
import { NotificationService } from './service.js';
import {
  registerNotificationSubscriber,
  type SubmissionOwnerPort,
  type UserDirectoryPort,
} from './subscriber.js';

export {
  NotificationService,
  type CreateNotificationsInput,
  type NotificationListResult,
  type NotificationRepository,
  type SubmissionOwnerPort,
  type UserDirectoryPort,
};

export interface CreateIntegrationNotificationModuleOptions {
  prisma?: PrismaClient;
  repository?: NotificationRepository;
  eventBus: DomainEventBusPort;
  auth: Pick<AuthMiddleware, 'authenticate' | 'requireTenant'>;
  userDirectory: UserDirectoryPort;
  submissionOwners: SubmissionOwnerPort;
  dbOptions?: TenantDbOptions;
}

export interface IntegrationNotificationModule {
  notificationsRouter: Router;
  service: NotificationService;
  unsubscribe: () => void;
}

/**
 * Public entrypoint for the `integration-notification` module (modular monolith boundary).
 *
 * TODO(M10, Out of demo scope): external channels, digests and quiet hours (`FR-10.5`), webhooks,
 * API keys, the widget, the MCP server and the vendor portal (`FR-10.1`-`FR-10.8`).
 */
export function createIntegrationNotificationModule(
  options: CreateIntegrationNotificationModuleOptions,
): IntegrationNotificationModule {
  let repository = options.repository;
  if (!repository) {
    if (!options.prisma) {
      throw new Error('createIntegrationNotificationModule requires either prisma or repository');
    }
    repository = new PrismaNotificationRepository(options.prisma, options.dbOptions);
  }

  const service = new NotificationService(repository);
  const unsubscribe = registerNotificationSubscriber({
    eventBus: options.eventBus,
    service,
    userDirectory: options.userDirectory,
    submissionOwners: options.submissionOwners,
  });

  return {
    notificationsRouter: createNotificationsRouter(new NotificationController(service), options.auth),
    service,
    unsubscribe,
  };
}
