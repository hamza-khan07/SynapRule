import type { CheckStatus } from '@synaprule/shared';

/**
 * Checks the agent ran in this browser. The API can fetch one check by id
 * (`GET /api/v1/checks/:checkId`) but cannot list a user's checks yet
 * (docs/ADMIN_CONSOLE.md, gap G-12), so ids are remembered locally.
 * TODO(UC-09): replace with the agent's own check history once the API lists it.
 */
export interface RecentCheck {
  checkId: string;
  taskType: string;
  checkStatus: CheckStatus;
  flagCount: number;
  createdAt: string;
}

const MAX = 8;
const key = (userId: string) => `synaprule.recent-checks.${userId}`;

export function readRecentChecks(userId: string): RecentCheck[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key(userId)) ?? '[]') as unknown;
    return Array.isArray(parsed) ? (parsed as RecentCheck[]).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberCheck(userId: string, check: RecentCheck): void {
  try {
    const next = [check, ...readRecentChecks(userId).filter((c) => c.checkId !== check.checkId)].slice(0, MAX);
    window.localStorage.setItem(key(userId), JSON.stringify(next));
  } catch {
    // storage unavailable
  }
}
