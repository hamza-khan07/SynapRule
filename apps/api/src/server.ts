import { Redis } from 'ioredis';
import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { createAIGovernanceModule } from './modules/ai-governance/index.js';
import { createAnalyticsRiskModule } from './modules/analytics-risk/index.js';
import { createCoachingModule } from './modules/coaching/index.js';
import { createOversightAuditModule } from './modules/oversight-audit/index.js';
import {
  BullMqPolicyIngestionQueue,
  MinioS3Storage,
  createPolicyManagementModule,
} from './modules/policy-management/index.js';
import { createRuleEngineModule } from './modules/rule-engine/index.js';
import {
  createTenancyIdentityModule,
  RedisSessionStore,
} from './modules/tenancy-identity/index.js';
import { createPrismaClient } from './shared/db/prisma.js';
import { DomainEventBus } from './shared/events/bus.js';

async function main(): Promise<void> {
  const env = getEnv();
  const prisma = createPrismaClient({ databaseUrl: env.DATABASE_URL });
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true });
  await redis.connect();

  const bullmqConnection = {
    url: env.REDIS_URL,
    maxRetriesPerRequest: null,
  };

  const eventBus = new DomainEventBus();
  const sessionStore = new RedisSessionStore(redis);
  const tenancyIdentity = createTenancyIdentityModule({
    prisma,
    sessionStore,
    eventBus,
    jwtSecret: env.JWT_SECRET,
    cookieSecure: env.COOKIE_SECURE,
    sessionInactivityMinutes: env.SESSION_INACTIVITY_MINUTES,
  });

  const aiGovernance = createAIGovernanceModule({
    prisma,
    aiServiceBaseUrl: env.AI_SERVICE_URL,
    cloudLlm: {
      baseUrl: env.LLM_CLOUD_BASE_URL,
      apiKey: env.LLM_CLOUD_API_KEY,
      model: env.LLM_CLOUD_MODEL,
    },
    ollamaLlm: {
      baseUrl: env.OLLAMA_BASE_URL,
      model: env.OLLAMA_MODEL,
    },
    eventBus,
  });

  const storage = new MinioS3Storage({
    endpoint: env.MINIO_ENDPOINT,
    accessKey: env.MINIO_ROOT_USER,
    secretKey: env.MINIO_ROOT_PASSWORD,
    bucket: env.MINIO_BUCKET,
  });

  const ingestionQueue = new BullMqPolicyIngestionQueue(bullmqConnection);
  const policyManagement = createPolicyManagementModule({
    prisma,
    storage,
    ingestionQueue,
    redisConnection: bullmqConnection,
    aiGovernance: aiGovernance.facade,
    eventBus,
    auth: tenancyIdentity,
  });
  const ingestionWorker = policyManagement.startWorker();

  const ruleEngine = createRuleEngineModule({
    prisma,
    policyLookup: policyManagement.service,
    aiGovernance: aiGovernance.facade,
    eventBus,
    auth: tenancyIdentity,
  });

  const coaching = createCoachingModule({
    prisma,
    ruleEngine: ruleEngine.service,
    policyRetrieval: policyManagement.service,
    aiGovernance: aiGovernance.facade,
    eventBus,
    auth: tenancyIdentity,
  });

  const oversightAudit = createOversightAuditModule({
    prisma,
    eventBus,
    auth: tenancyIdentity,
    coachingOversight: coaching.service,
  });

  coaching.service.setAbstentionEscalationHandler(async (payload) => {
    if (oversightAudit.oversightService) {
      await oversightAudit.oversightService.createEscalationFromAbstention(payload);
    }
  });

  const analyticsRisk = createAnalyticsRiskModule({
    prisma,
    auth: tenancyIdentity,
  });

  const app = createApp({
    webOrigin: env.WEB_ORIGIN,
    eventBus,
    tenancyIdentity,
    oversightAudit,
    policyManagement,
    ruleEngine,
    coaching,
    analyticsRisk,
    checkDatabase: async () => {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
  });

  const server = app.listen(env.API_PORT, () => {
    console.log(`[api] SynapRule API listening on port ${env.API_PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[api] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await ingestionWorker.close().catch(() => undefined);
      await ingestionQueue.close().catch(() => undefined);
      await redis.quit().catch(() => undefined);
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main();
