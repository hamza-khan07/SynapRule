import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

describe('env validation', () => {
  const validBase = {
    JWT_SECRET: '0123456789abcdef0123456789abcdef',
    DATABASE_URL: 'postgresql://app_user:pass@localhost:5432/synaprule',
  };

  it('parses valid environment configuration with safe defaults', () => {
    const env = parseEnv({
      ...validBase,
      COOKIE_SECURE: 'false',
      API_PORT: '4100',
    });

    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4100);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.SESSION_INACTIVITY_MINUTES).toBe(30);
    expect(env.WEB_ORIGIN).toBe('http://localhost:3000');
  });

  it('parses COOKIE_SECURE="true" as boolean true', () => {
    const env = parseEnv({
      ...validBase,
      COOKIE_SECURE: 'true',
      NODE_ENV: 'production',
    });

    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.NODE_ENV).toBe('production');
  });

  it('throws clear validation errors without echoing secret values', () => {
    const shortSecret = 'too-short-secret';
    expect(() =>
      parseEnv({
        JWT_SECRET: shortSecret,
        DATABASE_URL: 'not-a-url',
      }),
    ).toThrow(/Invalid environment configuration/);

    try {
      parseEnv({
        JWT_SECRET: shortSecret,
        DATABASE_URL: 'not-a-url',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).toContain('JWT_SECRET');
      expect(msg).toContain('DATABASE_URL');
      expect(msg).not.toContain(shortSecret);
    }
  });
});
