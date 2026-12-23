import { Prisma, type PrismaClient } from '@prisma/client';
import {
  LedgerEventType,
  UuidSchema,
  type LedgerEntriesQuery,
  type LedgerEntriesResponse,
  type LedgerEntryDto,
  type VerifyLedgerResponse,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { BadRequestError } from '../../shared/errors/app-error.js';
import {
  LEDGER_CHECKPOINT_INTERVAL,
  canonicalJson,
  computeGenesisPrevHash,
  computeLedgerEntryHash,
  computeMerkleRoot,
  redactLedgerPayload,
  sha256Hex,
} from './merkle.js';

const MAX_SERIALIZABLE_RETRIES = 3;

export interface LedgerAppendInput {
  tenantId: string;
  actorUserId: string | null;
  eventType: LedgerEventType;
  payload: Record<string, unknown>;
}

export interface LedgerServiceOptions {
  prisma: PrismaClient;
  dbOptions?: TenantDbOptions;
  checkpointInterval?: number;
}

function isSerializationRetryError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
    return true;
  }
  if (err instanceof Error) {
    return (
      err.message.includes('40001') ||
      err.message.toLowerCase().includes('could not serialize access')
    );
  }
  return false;
}

/**
 * Append-only per-tenant SHA-256 hash-chained audit ledger (`SRDS Algorithm 3`, `FR-7.1`, `FR-7.2`).
 */
export class LedgerService {
  private readonly checkpointInterval: number;

  constructor(private readonly options: LedgerServiceOptions) {
    const interval = options.checkpointInterval ?? LEDGER_CHECKPOINT_INTERVAL;
    if (!Number.isInteger(interval) || interval < 1) {
      throw new Error('checkpointInterval must be a positive integer');
    }
    this.checkpointInterval = interval;
  }

  public async append(input: LedgerAppendInput): Promise<LedgerEntryDto> {
    const tenantId = UuidSchema.parse(input.tenantId);
    const actorUserId = input.actorUserId === null ? null : UuidSchema.parse(input.actorUserId);

    for (let attempt = 1; attempt <= MAX_SERIALIZABLE_RETRIES; attempt += 1) {
      try {
        return await this.appendOnce({
          tenantId,
          actorUserId,
          eventType: input.eventType,
          payload: input.payload,
        });
      } catch (err) {
        if (isSerializationRetryError(err) && attempt < MAX_SERIALIZABLE_RETRIES) {
          continue;
        }
        throw err;
      }
    }

    throw new Error('Ledger append failed after maximum serialization retries');
  }

  private async appendOnce(input: LedgerAppendInput): Promise<LedgerEntryDto> {
    const { tenantId, actorUserId, eventType, payload } = input;
    const localRole = this.options.dbOptions?.localRole;

    return this.options.prisma.$transaction(
      async (tx) => {
        if (localRole !== undefined) {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE "${localRole}"`);
        }
        await tx.$executeRaw`SELECT set_config('app.current_tenant', ${tenantId}, true)`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId})::bigint)`;

        const last = await tx.ledgerEntry.findFirst({
          where: { tenantId },
          orderBy: { seq: 'desc' },
          select: { seq: true, hash: true },
        });

        const seq = last === null ? 1 : last.seq + 1;
        const prevHash = last === null ? computeGenesisPrevHash(tenantId) : last.hash;

        const redacted = redactLedgerPayload(payload);
        const payloadHash = sha256Hex(canonicalJson(redacted));
        const createdAt = new Date();
        const timestampUtc = createdAt.toISOString();

        const hash = computeLedgerEntryHash({
          prevHash,
          tenantId,
          seq,
          eventType,
          payloadHash,
          timestampUtc,
        });

        await tx.ledgerEntry.create({
          data: {
            tenantId,
            seq,
            actorUserId,
            eventType,
            payload: redacted as Prisma.InputJsonValue,
            payloadHash,
            prevHash,
            hash,
            createdAt,
          },
        });

        if (seq % this.checkpointInterval === 0) {
          const rangeStart = seq - this.checkpointInterval + 1;
          const rangeEntries = await tx.ledgerEntry.findMany({
            where: {
              tenantId,
              seq: { gte: rangeStart, lte: seq },
            },
            orderBy: { seq: 'asc' },
            select: { hash: true },
          });
          const merkleRoot = computeMerkleRoot(rangeEntries.map((entry) => entry.hash));

          await tx.ledgerCheckpoint.create({
            data: {
              tenantId,
              upToSeq: seq,
              merkleRoot,
              createdAt,
            },
          });
        }

        return {
          tenantId,
          seq,
          actorUserId,
          eventType,
          payload: redacted,
          payloadHash,
          prevHash,
          hash,
          createdAt: timestampUtc,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /** Newest-first page of ledger entries (`FR-7.1`, `UC-18`); payloads are already PII-redacted. */
  public async listEntries(
    tenantIdInput: string,
    query: LedgerEntriesQuery,
  ): Promise<LedgerEntriesResponse> {
    const tenantId = UuidSchema.parse(tenantIdInput);
    const where: Prisma.LedgerEntryWhereInput = {
      tenantId,
      ...(query.eventType ? { eventType: query.eventType } : {}),
    };

    return withTenantTransaction(
      this.options.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.ledgerEntry.findMany({
          where: {
            ...where,
            ...(query.beforeSeq !== undefined ? { seq: { lt: query.beforeSeq } } : {}),
          },
          orderBy: { seq: 'desc' },
          take: query.limit,
        });
        const totalCount = await tx.ledgerEntry.count({ where });
        const latest = await tx.ledgerEntry.findFirst({
          where: { tenantId },
          orderBy: { seq: 'desc' },
          select: { seq: true },
        });

        return {
          items: rows.map((row) => ({
            tenantId: row.tenantId,
            seq: row.seq,
            actorUserId: row.actorUserId,
            eventType: row.eventType as LedgerEventType,
            payload: row.payload as Record<string, unknown>,
            payloadHash: row.payloadHash,
            prevHash: row.prevHash,
            hash: row.hash,
            createdAt: row.createdAt.toISOString(),
          })),
          totalCount,
          latestSeq: latest?.seq ?? 0,
        };
      },
      this.options.dbOptions,
    );
  }

  /** Latest successful sign-in per user, derived from `LOGIN_SUCCESS` ledger entries. */
  public async getLastLoginByUser(tenantIdInput: string): Promise<Map<string, string>> {
    const tenantId = UuidSchema.parse(tenantIdInput);
    return withTenantTransaction(
      this.options.prisma,
      tenantId,
      async (tx) => {
        const rows = await tx.ledgerEntry.groupBy({
          by: ['actorUserId'],
          where: {
            tenantId,
            eventType: LedgerEventType.LOGIN_SUCCESS,
            actorUserId: { not: null },
          },
          _max: { createdAt: true },
        });
        const result = new Map<string, string>();
        for (const row of rows) {
          if (row.actorUserId && row._max.createdAt) {
            result.set(row.actorUserId, row._max.createdAt.toISOString());
          }
        }
        return result;
      },
      this.options.dbOptions,
    );
  }

  public async verify(
    tenantIdInput: string,
    fromSeq = 1,
    toSeq?: number,
  ): Promise<VerifyLedgerResponse> {
    const tenantId = UuidSchema.parse(tenantIdInput);
    if (!Number.isInteger(fromSeq) || fromSeq < 1) {
      throw new BadRequestError('fromSeq must be an integer >= 1');
    }
    if (toSeq !== undefined && (!Number.isInteger(toSeq) || toSeq < fromSeq)) {
      throw new BadRequestError('toSeq must be an integer >= fromSeq');
    }

    return withTenantTransaction(
      this.options.prisma,
      tenantId,
      async (tx) => {
        const verifiedAt = new Date().toISOString();

        let effectiveToSeq = toSeq;
        if (effectiveToSeq === undefined) {
          const latest = await tx.ledgerEntry.findFirst({
            where: { tenantId },
            orderBy: { seq: 'desc' },
            select: { seq: true },
          });
          if (!latest) {
            return {
              intact: true,
              entriesChecked: 0,
              checkpointsChecked: 0,
              firstBrokenSeq: null,
              brokenCheckpointSeq: null,
              verifiedAt,
            };
          }
          effectiveToSeq = latest.seq;
        }

        if (fromSeq > effectiveToSeq) {
          return {
            intact: true,
            entriesChecked: 0,
            checkpointsChecked: 0,
            firstBrokenSeq: null,
            brokenCheckpointSeq: null,
            verifiedAt,
          };
        }

        let prevHash: string;
        if (fromSeq === 1) {
          prevHash = computeGenesisPrevHash(tenantId);
        } else {
          const prior = await tx.ledgerEntry.findUnique({
            where: { tenantId_seq: { tenantId, seq: fromSeq - 1 } },
            select: { hash: true },
          });
          if (!prior) {
            return {
              intact: false,
              entriesChecked: 0,
              checkpointsChecked: 0,
              firstBrokenSeq: fromSeq,
              brokenCheckpointSeq: null,
              verifiedAt,
            };
          }
          prevHash = prior.hash;
        }

        const entries = await tx.ledgerEntry.findMany({
          where: {
            tenantId,
            seq: { gte: fromSeq, lte: effectiveToSeq },
          },
          orderBy: { seq: 'asc' },
        });

        let entriesChecked = 0;
        let expectedSeq = fromSeq;
        const hashBySeq = new Map<number, string>();

        for (const entry of entries) {
          entriesChecked += 1;

          if (entry.seq !== expectedSeq) {
            return {
              intact: false,
              entriesChecked,
              checkpointsChecked: 0,
              firstBrokenSeq: expectedSeq,
              brokenCheckpointSeq: null,
              verifiedAt,
            };
          }

          const recomputedPayloadHash = sha256Hex(canonicalJson(entry.payload));
          const recomputedHash = computeLedgerEntryHash({
            prevHash,
            tenantId,
            seq: entry.seq,
            eventType: entry.eventType,
            payloadHash: entry.payloadHash,
            timestampUtc: entry.createdAt.toISOString(),
          });

          if (
            entry.prevHash !== prevHash ||
            recomputedPayloadHash !== entry.payloadHash ||
            recomputedHash !== entry.hash
          ) {
            return {
              intact: false,
              entriesChecked,
              checkpointsChecked: 0,
              firstBrokenSeq: entry.seq,
              brokenCheckpointSeq: null,
              verifiedAt,
            };
          }

          hashBySeq.set(entry.seq, entry.hash);
          prevHash = entry.hash;
          expectedSeq += 1;
        }

        if (expectedSeq <= effectiveToSeq) {
          return {
            intact: false,
            entriesChecked,
            checkpointsChecked: 0,
            firstBrokenSeq: expectedSeq,
            brokenCheckpointSeq: null,
            verifiedAt,
          };
        }

        const checkpoints = await tx.ledgerCheckpoint.findMany({
          where: {
            tenantId,
            upToSeq: {
              gte: fromSeq + this.checkpointInterval - 1,
              lte: effectiveToSeq,
            },
          },
          orderBy: { upToSeq: 'asc' },
        });

        let checkpointsChecked = 0;
        for (const checkpoint of checkpoints) {
          checkpointsChecked += 1;
          const startSeq = checkpoint.upToSeq - this.checkpointInterval + 1;
          const chunkHashes: string[] = [];

          for (let seq = startSeq; seq <= checkpoint.upToSeq; seq += 1) {
            const h = hashBySeq.get(seq);
            if (h === undefined) {
              return {
                intact: false,
                entriesChecked,
                checkpointsChecked,
                firstBrokenSeq: null,
                brokenCheckpointSeq: checkpoint.upToSeq,
                verifiedAt,
              };
            }
            chunkHashes.push(h);
          }

          const recomputedRoot = computeMerkleRoot(chunkHashes);
          if (recomputedRoot !== checkpoint.merkleRoot) {
            return {
              intact: false,
              entriesChecked,
              checkpointsChecked,
              firstBrokenSeq: null,
              brokenCheckpointSeq: checkpoint.upToSeq,
              verifiedAt,
            };
          }
        }

        return {
          intact: true,
          entriesChecked,
          checkpointsChecked,
          firstBrokenSeq: null,
          brokenCheckpointSeq: null,
          verifiedAt,
        };
      },
      this.options.dbOptions,
    );
  }
}
