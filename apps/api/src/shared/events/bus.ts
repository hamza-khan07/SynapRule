import type {
  DomainEvent,
  DomainEventBusPort,
  DomainEventByType,
  DomainEventHandler,
  DomainEventType,
} from '@synaprule/shared';

export type DomainEventErrorHandler = (error: unknown, event: DomainEvent) => void;

export interface DomainEventBusOptions {
  onError?: DomainEventErrorHandler;
}

/**
 * Typed in-process domain event bus for cross-module side effects (SRDS ADR-002).
 */
export class DomainEventBus implements DomainEventBusPort {
  private readonly handlers = new Map<DomainEventType, Set<DomainEventHandler<DomainEventType>>>();
  private readonly wildcardHandlers = new Set<DomainEventHandler>();
  private readonly onError: DomainEventErrorHandler;

  constructor(options: DomainEventBusOptions = {}) {
    this.onError =
      options.onError ??
      ((error, event) => {
        const message = error instanceof Error ? error.message : 'Unknown handler failure';
        console.error(`[DomainEventBus] Handler failed for event ${event.type}: ${message}`);
      });
  }

  public subscribe<TType extends DomainEventType>(
    type: TType,
    handler: DomainEventHandler<TType>,
  ): () => void {
    let bucket = this.handlers.get(type);
    if (!bucket) {
      bucket = new Set();
      this.handlers.set(type, bucket);
    }
    const wrapped = handler as DomainEventHandler<DomainEventType>;
    bucket.add(wrapped);

    return () => {
      bucket.delete(wrapped);
      if (bucket.size === 0) {
        this.handlers.delete(type);
      }
    };
  }

  public subscribeAll(handler: DomainEventHandler): () => void {
    this.wildcardHandlers.add(handler);
    return () => {
      this.wildcardHandlers.delete(handler);
    };
  }

  public async publish<TType extends DomainEventType>(
    event: DomainEventByType<TType>,
  ): Promise<void> {
    const typedSet = this.handlers.get(event.type);
    const listeners: Array<DomainEventHandler<DomainEventType>> = [
      ...(typedSet ? Array.from(typedSet) : []),
      ...Array.from(this.wildcardHandlers),
    ];

    if (listeners.length === 0) {
      return;
    }

    const results = await Promise.allSettled(
      listeners.map((listener) => Promise.resolve().then(() => listener(event))),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.onError(result.reason, event as DomainEvent);
      }
    }
  }

  public listenerCount(type?: DomainEventType): number {
    if (type === undefined) {
      let count = this.wildcardHandlers.size;
      for (const bucket of this.handlers.values()) {
        count += bucket.size;
      }
      return count;
    }
    return (this.handlers.get(type)?.size ?? 0) + this.wildcardHandlers.size;
  }

  public clear(): void {
    this.handlers.clear();
    this.wildcardHandlers.clear();
  }
}
