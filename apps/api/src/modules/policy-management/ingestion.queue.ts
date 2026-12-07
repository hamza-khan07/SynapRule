import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import type { DocumentFormat } from '@synaprule/shared';

export const POLICY_INGESTION_QUEUE = 'policy-ingestion';

export interface PolicyIngestionJobPayload {
  tenantId: string;
  documentId: string;
  documentVersionId: string;
  objectKey: string;
  format: DocumentFormat;
}

export interface IngestionQueuePort {
  enqueue(payload: PolicyIngestionJobPayload): Promise<string>;
  close(): Promise<void>;
}

/**
 * BullMQ queue adapter for asynchronous policy ingestion (`parse -> embed -> save`).
 */
export class BullMqPolicyIngestionQueue implements IngestionQueuePort {
  private readonly queue: Queue<PolicyIngestionJobPayload>;

  constructor(connection: ConnectionOptions) {
    this.queue = new Queue<PolicyIngestionJobPayload>(POLICY_INGESTION_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }

  public async enqueue(payload: PolicyIngestionJobPayload): Promise<string> {
    const job = await this.queue.add('ingest-policy-document', payload, {
      jobId: `ingest-${payload.documentVersionId}`,
    });
    return job.id ?? payload.documentVersionId;
  }

  public async close(): Promise<void> {
    await this.queue.close();
  }
}

/**
 * Starts a BullMQ worker processing `policy-ingestion` jobs.
 */
export function createPolicyIngestionWorker(
  connection: ConnectionOptions,
  processor: (payload: PolicyIngestionJobPayload) => Promise<void>,
): Worker<PolicyIngestionJobPayload> {
  return new Worker<PolicyIngestionJobPayload>(
    POLICY_INGESTION_QUEUE,
    async (job) => {
      await processor(job.data);
    },
    {
      connection,
      concurrency: 2,
    },
  );
}

/**
 * Synchronous/in-process queue for deterministic unit tests without Redis.
 */
export class InlinePolicyIngestionQueue implements IngestionQueuePort {
  public readonly enqueued: PolicyIngestionJobPayload[] = [];

  constructor(private readonly processor?: (payload: PolicyIngestionJobPayload) => Promise<void>) {}

  public async enqueue(payload: PolicyIngestionJobPayload): Promise<string> {
    this.enqueued.push(payload);
    if (this.processor) {
      await this.processor(payload);
    }
    return payload.documentVersionId;
  }

  public async close(): Promise<void> {}
}
