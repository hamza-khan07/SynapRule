import { describe, expect, it, vi } from 'vitest';
import { DomainEventTypes, RoleName, createDomainEvent } from '@synaprule/shared';
import { DomainEventBus } from '../../src/shared/events/bus.js';

describe('DomainEventBus', () => {
  const sampleEvent = createDomainEvent({
    type: DomainEventTypes.AUTH_LOGIN_SUCCEEDED,
    tenantId: '11111111-1111-4111-8111-111111111111',
    actorUserId: '22222222-2222-4222-8222-222222222222',
    payload: {
      userId: '22222222-2222-4222-8222-222222222222',
      role: RoleName.FRONTLINE_AGENT,
    },
  });

  it('delivers typed and wildcard events and supports unsubscribing', async () => {
    const bus = new DomainEventBus();
    const typedListener = vi.fn();
    const wildcardListener = vi.fn();

    const unsubTyped = bus.subscribe(DomainEventTypes.AUTH_LOGIN_SUCCEEDED, typedListener);
    const unsubWild = bus.subscribeAll(wildcardListener);

    await bus.publish(sampleEvent);
    expect(typedListener).toHaveBeenCalledTimes(1);
    expect(typedListener).toHaveBeenCalledWith(sampleEvent);
    expect(wildcardListener).toHaveBeenCalledTimes(1);

    unsubTyped();
    unsubWild();
    await bus.publish(sampleEvent);
    expect(typedListener).toHaveBeenCalledTimes(1);
    expect(wildcardListener).toHaveBeenCalledTimes(1);
  });

  it('isolates handler errors without blocking other subscribers', async () => {
    const onError = vi.fn();
    const bus = new DomainEventBus({ onError });
    const healthyListener = vi.fn();

    bus.subscribe(DomainEventTypes.AUTH_LOGIN_SUCCEEDED, () => {
      throw new Error('ledger sink failed');
    });
    bus.subscribe(DomainEventTypes.AUTH_LOGIN_SUCCEEDED, healthyListener);

    await bus.publish(sampleEvent);

    expect(healthyListener).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
