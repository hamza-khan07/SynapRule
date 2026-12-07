import type { Redis } from 'ioredis';
import type { RoleName } from '@synaprule/shared';

export const SESSION_COOKIE_NAME = 'synaprule_session';

export interface SessionRecord {
  sessionId: string;
  userId: string;
  tenantId: string;
  role: RoleName;
  tokenVersion: number;
  createdAt: string;
}

export interface SessionStore {
  createSession(record: SessionRecord, ttlSeconds: number): Promise<void>;
  touchSession(sessionId: string, ttlSeconds: number): Promise<SessionRecord | null>;
  deleteSession(sessionId: string): Promise<void>;
}

const SESSION_KEY_PREFIX = 'synaprule:session:';

function formatSessionKey(sessionId: string): string {
  return `${SESSION_KEY_PREFIX}${sessionId}`;
}

/**
 * Redis-backed 30-minute sliding session store (`SE-11`).
 */
export class RedisSessionStore implements SessionStore {
  constructor(private readonly redis: Redis) {}

  public async createSession(record: SessionRecord, ttlSeconds: number): Promise<void> {
    await this.redis.set(
      formatSessionKey(record.sessionId),
      JSON.stringify(record),
      'EX',
      ttlSeconds,
    );
  }

  public async touchSession(sessionId: string, ttlSeconds: number): Promise<SessionRecord | null> {
    const key = formatSessionKey(sessionId);
    const raw = await this.redis.getex(key, 'EX', ttlSeconds);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as SessionRecord;
  }

  public async deleteSession(sessionId: string): Promise<void> {
    await this.redis.del(formatSessionKey(sessionId));
  }
}

/**
 * Deterministic in-memory sliding session store for unit/Supertest tests without Docker Redis.
 */
export class InMemorySessionStore implements SessionStore {
  private readonly entries = new Map<string, { record: SessionRecord; expiresAtMs: number }>();

  constructor(private readonly nowMs: () => number = () => Date.now()) {}

  public async createSession(record: SessionRecord, ttlSeconds: number): Promise<void> {
    this.entries.set(record.sessionId, {
      record,
      expiresAtMs: this.nowMs() + ttlSeconds * 1000,
    });
  }

  public async touchSession(sessionId: string, ttlSeconds: number): Promise<SessionRecord | null> {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      return null;
    }
    if (this.nowMs() >= entry.expiresAtMs) {
      this.entries.delete(sessionId);
      return null;
    }
    entry.expiresAtMs = this.nowMs() + ttlSeconds * 1000;
    return entry.record;
  }

  public async deleteSession(sessionId: string): Promise<void> {
    this.entries.delete(sessionId);
  }
}
