import {
  mapDomainEventToLedgerEventType,
  type DomainEvent,
  type DomainEventBusPort,
  type LedgerEntryDto,
} from '@synaprule/shared';
import type { LedgerAppendInput } from './ledger.service.js';

export interface LedgerAppender {
  append(input: LedgerAppendInput): Promise<LedgerEntryDto>;
}

export interface AuditSubscriberEventBus extends DomainEventBusPort {
  subscribeAll(handler: (event: DomainEvent) => void | Promise<void>): () => void;
}

/**
 * Subscribes to all domain events on `DomainEventBus` and appends them to the
 * tenant's tamper-evident audit ledger (`FR-C.7`, `FR-7.1`).
 */
export function registerAuditLedgerSubscriber(
  eventBus: AuditSubscriberEventBus,
  ledger: LedgerAppender,
): () => void {
  return eventBus.subscribeAll(async (event: DomainEvent) => {
    const eventType = mapDomainEventToLedgerEventType(event);
    await ledger.append({
      tenantId: event.tenantId,
      actorUserId: event.actorUserId,
      eventType,
      payload: {
        eventId: event.eventId,
        occurredAt: event.occurredAt,
        ...(event.correlationId !== undefined ? { correlationId: event.correlationId } : {}),
        ...(event.payload as Record<string, unknown>),
      },
    });
  });
}
