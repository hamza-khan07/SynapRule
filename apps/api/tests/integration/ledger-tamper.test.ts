import crypto from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DomainEventTypes, LedgerEventType, RoleName, createDomainEvent } from '@synaprule/shared';
import { loadLocalEnvFile, parseEnv } from '../../src/config/env.js';
import {
  LedgerService,
  computeGenesisPrevHash,
  registerAuditLedgerSubscriber,
  sha256Hex,
} from '../../src/modules/oversight-audit/index.js';
import { createPrismaClient, withTenantTransaction } from '../../src/shared/db/prisma.js';
import { DomainEventBus } from '../../src/shared/events/bus.js';

describe('PostgreSQL tamper-evident audit ledger integration (Algorithm 3)', () => {
  loadLocalEnvFile(path.resolve(process.cwd(), '.env'));
  const env = parseEnv(process.env);

  const migratorPrisma = createPrismaClient({
    databaseUrl: env.DATABASE_MIGRATE_URL ?? env.DATABASE_URL,
  });
  const runtimePrisma = createPrismaClient({
    databaseUrl: env.DATABASE_URL,
  });

  const runSuffix = crypto.randomUUID().slice(0, 8);
  const checkpointTenantId = crypto.randomUUID();
  const chainTamperTenantId = crypto.randomUUID();
  let localRoleToEnforce: string | undefined;

  beforeAll(async () => {
    const [roleInfo] = await runtimePrisma.$queryRaw<Array<{ rolbypassrls: boolean }>>`
      SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user
    `;
    if (roleInfo?.rolbypassrls) {
      await migratorPrisma.$executeRawUnsafe('GRANT app_user TO CURRENT_USER');
      localRoleToEnforce = 'app_user';
    }

    await migratorPrisma.tenant.createMany({
      data: [
        {
          id: checkpointTenantId,
          name: `Ledger Checkpoint Tenant ${runSuffix}`,
          slug: `ledger-cp-${runSuffix}`,
          domain: `ledger-cp-${runSuffix}.example.invalid`,
        },
        {
          id: chainTamperTenantId,
          name: `Ledger Chain Tenant ${runSuffix}`,
          slug: `ledger-chain-${runSuffix}`,
          domain: `ledger-chain-${runSuffix}.example.invalid`,
        },
      ],
    });
  });

  afterAll(async () => {
    await runtimePrisma.$disconnect();
    await migratorPrisma.$disconnect();
  });

  it('appends hash-chained redacted entries via DomainEventBus, creates Merkle checkpoints, and detects checkpoint tampering via migrator', async () => {
    const ledger = new LedgerService({
      prisma: runtimePrisma,
      dbOptions: { localRole: localRoleToEnforce },
      checkpointInterval: 3,
    });
    const eventBus = new DomainEventBus();
    const unsubscribe = registerAuditLedgerSubscriber(eventBus, ledger);

    try {
      await eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.AUTH_LOGIN_SUCCEEDED,
          tenantId: checkpointTenantId,
          actorUserId: null,
          payload: {
            userId: '30000000-0000-4000-8000-000000000001',
            role: RoleName.AUDITOR,
          },
        }),
      );

      await eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.AUTH_LOGIN_FAILED,
          tenantId: checkpointTenantId,
          actorUserId: null,
          payload: {
            userId: '30000000-0000-4000-8000-000000000001',
            failedAttempts: 1,
          },
        }),
      );

      // 3rd entry includes synthetic CNIC to verify PII redaction and triggers checkpointInterval=3
      const third = await ledger.append({
        tenantId: checkpointTenantId,
        actorUserId: null,
        eventType: LedgerEventType.CHECK_RESULT,
        payload: {
          note: 'Customer CNIC 35202-1234567-1 flagged',
        },
      });

      expect(third.seq).toBe(3);
      expect(third.payload.note).toBe('Customer CNIC [REDACTED_CNIC] flagged');

      const intactResult = await ledger.verify(checkpointTenantId);
      expect(intactResult).toMatchObject({
        intact: true,
        entriesChecked: 3,
        checkpointsChecked: 1,
        firstBrokenSeq: null,
        brokenCheckpointSeq: null,
      });

      // app_user UPDATE and DELETE on ledger_entry must fail
      await expect(
        withTenantTransaction(
          runtimePrisma,
          checkpointTenantId,
          (tx) =>
            tx.$executeRaw`
              UPDATE "ledger_entry"
              SET "event_type" = 'TAMPERED'
              WHERE "tenant_id" = ${checkpointTenantId}::uuid AND "seq" = 1
            `,
          { localRole: localRoleToEnforce },
        ),
      ).rejects.toThrow(/permission denied|append-only/i);

      await expect(
        withTenantTransaction(
          runtimePrisma,
          checkpointTenantId,
          (tx) =>
            tx.$executeRaw`
              DELETE FROM "ledger_entry"
              WHERE "tenant_id" = ${checkpointTenantId}::uuid AND "seq" = 1
            `,
          { localRole: localRoleToEnforce },
        ),
      ).rejects.toThrow(/permission denied|append-only/i);

      // Simulate rogue migrator tampering with the Merkle checkpoint root
      await migratorPrisma.$executeRaw`
        UPDATE "ledger_checkpoint"
        SET "merkle_root" = ${'f'.repeat(64)}
        WHERE "tenant_id" = ${checkpointTenantId}::uuid AND "up_to_seq" = 3
      `;

      const tamperedCheckpointResult = await ledger.verify(checkpointTenantId);
      expect(tamperedCheckpointResult).toMatchObject({
        intact: false,
        brokenCheckpointSeq: 3,
      });
    } finally {
      unsubscribe();
    }
  });

  it('detects forged/tampered ledger_entry inserted via migrator', async () => {
    const ledger = new LedgerService({
      prisma: runtimePrisma,
      dbOptions: { localRole: localRoleToEnforce },
    });

    await ledger.append({
      tenantId: chainTamperTenantId,
      actorUserId: null,
      eventType: LedgerEventType.TENANT_CREATED,
      payload: { slug: `ledger-chain-${runSuffix}` },
    });

    await ledger.append({
      tenantId: chainTamperTenantId,
      actorUserId: null,
      eventType: LedgerEventType.SETTINGS_CHANGED,
      payload: { confidenceThreshold: 0.8 },
    });

    expect((await ledger.verify(chainTamperTenantId)).intact).toBe(true);

    // Migrator inserts a forged seq=3 with a broken prev_hash
    await migratorPrisma.ledgerEntry.create({
      data: {
        tenantId: chainTamperTenantId,
        seq: 3,
        actorUserId: null,
        eventType: LedgerEventType.VERDICT,
        payload: { forged: true },
        payloadHash: sha256Hex('{"forged":true}'),
        prevHash: computeGenesisPrevHash(chainTamperTenantId), // wrong prevHash!
        hash: 'e'.repeat(64),
      },
    });

    const verifyResult = await ledger.verify(chainTamperTenantId);
    expect(verifyResult).toMatchObject({
      intact: false,
      firstBrokenSeq: 3,
      brokenCheckpointSeq: null,
    });
  });
});
