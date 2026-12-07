import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { RoleName } from '@synaprule/shared';
import {
  InMemorySessionStore,
  RedisSessionStore,
  type SessionRecord,
} from '../../src/modules/tenancy-identity/session-store.js';

describe('session stores', () => {
  const sampleRecord: SessionRecord = {
    sessionId: 'sess-123',
    userId: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
    role: RoleName.FRONTLINE_AGENT,
    tokenVersion: 0,
    createdAt: '2026-12-06T12:00:00.000Z',
  };

  it('delegates create, sliding touch (GETEX), and delete to Redis', async () => {
    const mockRedis = {
      set: vi.fn().mockResolvedValue('OK'),
      getex: vi.fn().mockResolvedValue(JSON.stringify(sampleRecord)),
      del: vi.fn().mockResolvedValue(1),
    } as unknown as Redis;

    const store = new RedisSessionStore(mockRedis);
    await store.createSession(sampleRecord, 1800);
    expect(mockRedis.set).toHaveBeenCalledWith(
      'synaprule:session:sess-123',
      JSON.stringify(sampleRecord),
      'EX',
      1800,
    );

    const touched = await store.touchSession('sess-123', 1800);
    expect(mockRedis.getex).toHaveBeenCalledWith('synaprule:session:sess-123', 'EX', 1800);
    expect(touched).toEqual(sampleRecord);

    await store.deleteSession('sess-123');
    expect(mockRedis.del).toHaveBeenCalledWith('synaprule:session:sess-123');
  });

  it('implements 30-minute sliding inactivity expiration in InMemorySessionStore', async () => {
    let nowMs = Date.parse('2026-12-06T12:00:00.000Z');
    const store = new InMemorySessionStore(() => nowMs);

    await store.createSession(sampleRecord, 1800);

    // Active after 25 minutes -> refreshes expiry to t + 55 min
    nowMs += 25 * 60 * 1000;
    expect(await store.touchSession('sess-123', 1800)).toEqual(sampleRecord);

    // Active 15 minutes later (40 min total, 15 min idle) -> still valid
    nowMs += 15 * 60 * 1000;
    expect(await store.touchSession('sess-123', 1800)).toEqual(sampleRecord);

    // Idle for 31 minutes -> expired
    nowMs += 31 * 60 * 1000;
    expect(await store.touchSession('sess-123', 1800)).toBeNull();
  });
});
