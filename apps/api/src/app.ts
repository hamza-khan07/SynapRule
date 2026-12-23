import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { AIGovernanceModule } from './modules/ai-governance/index.js';
import type { AnalyticsRiskModule } from './modules/analytics-risk/index.js';
import type { CoachingModule } from './modules/coaching/index.js';
import type { IntegrationNotificationModule } from './modules/integration-notification/index.js';
import type { OversightAuditModule } from './modules/oversight-audit/index.js';
import type { PolicyManagementModule } from './modules/policy-management/index.js';
import type { RuleEngineModule } from './modules/rule-engine/index.js';
import type { TenancyIdentityModule } from './modules/tenancy-identity/index.js';
import { DomainEventBus } from './shared/events/bus.js';
import { errorHandler, notFoundHandler, requestIdMiddleware } from './shared/middleware/index.js';

export interface CreateAppOptions {
  webOrigin?: string;
  eventBus?: DomainEventBus;
  checkDatabase?: () => Promise<boolean>;
  tenancyIdentity?: Pick<
    TenancyIdentityModule,
    | 'authRouter'
    | 'tenantsRouter'
    | 'usersRouter'
    | 'authenticate'
    | 'requireTenant'
    | 'meController'
  > &
    Partial<Pick<TenancyIdentityModule, 'adminUsersRouter' | 'teamsRouter' | 'meRouter'>>;
  oversightAudit?: Pick<OversightAuditModule, 'auditRouter'> &
    Partial<Pick<OversightAuditModule, 'oversightRouter'>>;
  policyManagement?: Pick<PolicyManagementModule, 'policyRouter'>;
  ruleEngine?: Pick<RuleEngineModule, 'ruleRouter'>;
  coaching?: Pick<CoachingModule, 'checksRouter' | 'coachingRouter'>;
  aiGovernance?: Pick<AIGovernanceModule, 'governanceRouter'>;
  analyticsRisk?: Pick<AnalyticsRiskModule, 'analyticsRouter'>;
  integrationNotification?: Pick<IntegrationNotificationModule, 'notificationsRouter'>;
}

/**
 * Configures the Express modular-monolith gateway with security headers,
 * `X-Request-Id` tracing, `/api/v1/health`, `/api/v1/auth/*`, and sanitized error handling.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const eventBus = options.eventBus ?? new DomainEventBus();

  app.disable('x-powered-by');
  app.locals.eventBus = eventBus;

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: options.webOrigin ?? 'http://localhost:3000',
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/v1/health', async (_req: Request, res: Response) => {
    const timestamp = new Date().toISOString();

    if (!options.checkDatabase) {
      res.status(200).json({
        status: 'ok',
        service: '@synaprule/api',
        database: 'unconfigured',
        timestamp,
      });
      return;
    }

    let dbHealthy = false;
    try {
      dbHealthy = await options.checkDatabase();
    } catch {
      dbHealthy = false;
    }

    if (!dbHealthy) {
      res.status(503).json({
        status: 'degraded',
        service: '@synaprule/api',
        database: 'disconnected',
        timestamp,
      });
      return;
    }

    res.status(200).json({
      status: 'ok',
      service: '@synaprule/api',
      database: 'connected',
      timestamp,
    });
  });

  if (options.tenancyIdentity) {
    app.use('/api/v1/auth', options.tenancyIdentity.authRouter);
    app.use('/api/v1/tenants', options.tenancyIdentity.tenantsRouter);
    app.use('/api/v1/users', options.tenancyIdentity.usersRouter);
    if (options.tenancyIdentity.adminUsersRouter) {
      app.use('/api/v1/admin/users', options.tenancyIdentity.adminUsersRouter);
    }
    if (options.tenancyIdentity.teamsRouter) {
      app.use('/api/v1/teams', options.tenancyIdentity.teamsRouter);
    }
    if (options.tenancyIdentity.meRouter) {
      app.use('/api/v1/me', options.tenancyIdentity.meRouter);
    } else {
      app.get(
        '/api/v1/me',
        options.tenancyIdentity.authenticate,
        options.tenancyIdentity.requireTenant(),
        options.tenancyIdentity.meController,
      );
    }
  }

  if (options.oversightAudit) {
    app.use('/api/v1/audit', options.oversightAudit.auditRouter);
    if (options.oversightAudit.oversightRouter) {
      app.use('/api/v1/oversight', options.oversightAudit.oversightRouter);
    }
  }

  if (options.policyManagement) {
    app.use('/api/v1/policies', options.policyManagement.policyRouter);
  }

  if (options.ruleEngine) {
    app.use('/api/v1/rules', options.ruleEngine.ruleRouter);
  }

  if (options.coaching) {
    app.use('/api/v1/checks', options.coaching.checksRouter);
    app.use('/api/v1/coaching', options.coaching.coachingRouter);
  }

  if (options.aiGovernance?.governanceRouter) {
    app.use('/api/v1/governance', options.aiGovernance.governanceRouter);
  }

  if (options.analyticsRisk) {
    app.use('/api/v1/analytics', options.analyticsRisk.analyticsRouter);
  }

  if (options.integrationNotification) {
    app.use('/api/v1/notifications', options.integrationNotification.notificationsRouter);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
