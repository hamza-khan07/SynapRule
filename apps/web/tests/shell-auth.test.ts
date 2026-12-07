import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleName } from '@synaprule/shared';
import { ApiClientError, apiClient, getApiBaseUrl } from '../src/lib/api-client';
import { getDefaultRouteForRole, resolveNavItemsForUser } from '../src/lib/navigation';

describe('apps/web cookie-auth API client and role-filtered navigation', () => {
  const originalFetch = globalThis.fetch;
  const originalApiUrl = process.env.NEXT_PUBLIC_API_URL;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiUrl === undefined) {
      delete process.env.NEXT_PUBLIC_API_URL;
    } else {
      process.env.NEXT_PUBLIC_API_URL = originalApiUrl;
    }
  });

  it('uses NEXT_PUBLIC_API_URL, sends credentials: include, and surfaces HTTP 423 lockout errors', async () => {
    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:4000/api/v1/';
    expect(getApiBaseUrl()).toBe('http://localhost:4000');

    process.env.NEXT_PUBLIC_API_URL = 'https://api.synaprule.local/';
    expect(getApiBaseUrl()).toBe('https://api.synaprule.local');

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.credentials).toBe('include');
      return new Response(
        JSON.stringify({
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'Account locked for 15 minutes after 5 consecutive failed login attempts',
            requestId: 'req-lock-1',
          },
        }),
        { status: 423, headers: { 'Content-Type': 'application/json' } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      apiClient.auth.login({
        email: 'agent@demobank.local',
        password: 'wrong-password',
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 423,
      code: 'ACCOUNT_LOCKED',
      requestId: 'req-lock-1',
    } satisfies Partial<ApiClientError>);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.synaprule.local/api/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
  });

  it('filters dashboard navigation menus strictly by role / allowedMenus', () => {
    const agentNav = resolveNavItemsForUser(RoleName.FRONTLINE_AGENT, [
      'agent-home',
      'task-check',
      'ask-policy',
    ]);
    expect(agentNav.map((item) => item.href)).toEqual([
      '/agent',
      '/coaching/submit',
      '/coaching/ask',
    ]);
    expect(getDefaultRouteForRole(RoleName.FRONTLINE_AGENT)).toBe('/agent');

    const officerNav = resolveNavItemsForUser(RoleName.COMPLIANCE_OFFICER);
    expect(officerNav.map((item) => item.href)).toEqual([
      '/reviewer',
      '/admin/policies',
      '/analytics',
    ]);
    expect(getDefaultRouteForRole(RoleName.COMPLIANCE_OFFICER)).toBe('/reviewer');

    const superAdminNav = resolveNavItemsForUser(RoleName.PLATFORM_SUPER_ADMIN);
    expect(superAdminNav.map((item) => item.href)).toEqual([
      '/super-admin/tenants',
      '/admin/governance',
    ]);

    const auditorNav = resolveNavItemsForUser(RoleName.AUDITOR);
    expect(auditorNav.map((item) => item.href)).toEqual(['/audit']);
  });
});
