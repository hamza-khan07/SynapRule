import { Redis } from 'ioredis';
import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { createOversightAuditModule } from './modules/oversight-audit/index.js';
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

  const oversightAudit = createOversightAuditModule({
    prisma,
    eventBus,
    auth: tenancyIdentity,
  });

  const app = createApp({
    webOrigin: env.WEB_ORIGIN,
    eventBus,
    tenancyIdentity,
    oversightAudit,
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
