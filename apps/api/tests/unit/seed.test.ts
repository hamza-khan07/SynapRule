import { describe, expect, it } from 'vitest';
import { RoleName } from '@synaprule/shared';
import { SEED_BCRYPT_COST, SEED_USER_SPECS, parseSeedPasswords } from '../../prisma/seed.js';

describe('seed configuration', () => {
  it('enforces bcrypt cost >= 12 and includes platform, demo-bank, and demo-law synthetic users', () => {
    expect(SEED_BCRYPT_COST).toBe(12);
    expect(SEED_USER_SPECS.map((u) => `${u.tenantSlug}:${u.role}`)).toEqual([
      `platform:${RoleName.PLATFORM_SUPER_ADMIN}`,
      `demo-bank:${RoleName.TENANT_ADMIN}`,
      `demo-bank:${RoleName.COMPLIANCE_OFFICER}`,
      `demo-bank:${RoleName.FRONTLINE_AGENT}`,
      `demo-bank:${RoleName.MANAGER}`,
      `demo-bank:${RoleName.AUDITOR}`,
      `demo-law:${RoleName.TENANT_ADMIN}`,
      `demo-law:${RoleName.FRONTLINE_AGENT}`,
    ]);
  });

  it('requires all SEED_* passwords from env and never echoes password values on failure', () => {
    const validEnv = {
      SEED_SUPER_ADMIN_PASSWORD: 'ChangeMeSuperAdmin!123',
      SEED_BANK_ADMIN_PASSWORD: 'ChangeMeBankAdmin!123',
      SEED_BANK_CO_PASSWORD: 'ChangeMeBankCO!123',
      SEED_BANK_AGENT_PASSWORD: 'ChangeMeBankAgent!123',
      SEED_BANK_MANAGER_PASSWORD: 'ChangeMeBankManager!123',
      SEED_BANK_AUDITOR_PASSWORD: 'ChangeMeBankAuditor!123',
      SEED_LAW_ADMIN_PASSWORD: 'ChangeMeLawAdmin!123',
      SEED_LAW_AGENT_PASSWORD: 'ChangeMeLawAgent!123',
    };

    expect(parseSeedPasswords(validEnv)).toEqual(validEnv);

    const badSecret = 'short!';
    try {
      parseSeedPasswords({
        ...validEnv,
        SEED_BANK_AGENT_PASSWORD: badSecret,
      });
      expect.unreachable('Expected parseSeedPasswords to throw');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      expect(msg).toContain('SEED_BANK_AGENT_PASSWORD');
      expect(msg).not.toContain(badSecret);
    }
  });
});
