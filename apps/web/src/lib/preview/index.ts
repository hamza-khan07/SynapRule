/**
 * PREVIEW DATA — clearly separated from live API data.
 *
 * These synthetic records back admin-console features whose backend endpoints do not
 * exist yet (see docs/ADMIN_CONSOLE.md → "Backend integration gaps"). Nothing here is
 * persisted, and every screen that renders it shows a "Preview data" indicator.
 * All names and emails are synthetic (`*.synaprule.local`); no real PII (SF-08).
 */
import { Language, RoleName, type UserDto } from '@synaprule/shared';

export interface PreviewAdminUser extends UserDto {
  tenantName: string;
  lastLoginAt: string | null;
  /** True for rows created/changed locally in this browser session. */
  previewOnly?: boolean;
}

const now = Date.now();
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString();
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();

function previewUser(
  id: number,
  fields: Pick<PreviewAdminUser, 'fullName' | 'email' | 'role' | 'tenantName' | 'isActive' | 'lastLoginAt'> & {
    createdDaysAgo: number;
    locked?: boolean;
  },
): PreviewAdminUser {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    tenantId: `00000000-0000-4000-9000-${fields.tenantName === 'Demo Bank' ? '000000000001' : '000000000002'}`,
    email: fields.email,
    fullName: fields.fullName,
    role: fields.role,
    teamId: null,
    language: Language.EN,
    isActive: fields.isActive,
    lockedUntil: fields.locked ? new Date(now + 9 * 60_000).toISOString() : null,
    createdAt: daysAgo(fields.createdDaysAgo),
    updatedAt: daysAgo(Math.max(0, fields.createdDaysAgo - 3)),
    tenantName: fields.tenantName,
    lastLoginAt: fields.lastLoginAt,
  };
}

/** Cross-tenant administrator directory (needs `GET /api/v1/admin/users` on the platform tenant). */
export const PREVIEW_ADMIN_USERS: PreviewAdminUser[] = [
  previewUser(1, { fullName: 'Ayesha Siddiqui', email: 'ayesha.admin@demobank.synaprule.local', role: RoleName.TENANT_ADMIN, tenantName: 'Demo Bank', isActive: true, lastLoginAt: hoursAgo(2), createdDaysAgo: 64 }),
  previewUser(2, { fullName: 'Bilal Qureshi', email: 'bilal.co@demobank.synaprule.local', role: RoleName.COMPLIANCE_OFFICER, tenantName: 'Demo Bank', isActive: true, lastLoginAt: hoursAgo(26), createdDaysAgo: 51 }),
  previewUser(3, { fullName: 'Sana Malik', email: 'sana.manager@demobank.synaprule.local', role: RoleName.MANAGER, tenantName: 'Demo Bank', isActive: true, lastLoginAt: daysAgo(3), createdDaysAgo: 48 }),
  previewUser(4, { fullName: 'Omar Farooq', email: 'omar.audit@demobank.synaprule.local', role: RoleName.AUDITOR, tenantName: 'Demo Bank', isActive: false, lastLoginAt: daysAgo(41), createdDaysAgo: 90 }),
  previewUser(5, { fullName: 'Hira Javed', email: 'hira.admin@demolaw.synaprule.local', role: RoleName.TENANT_ADMIN, tenantName: 'Demo Law Firm', isActive: true, lastLoginAt: hoursAgo(5), createdDaysAgo: 37 }),
  previewUser(6, { fullName: 'Kamran Shah', email: 'kamran.co@demolaw.synaprule.local', role: RoleName.COMPLIANCE_OFFICER, tenantName: 'Demo Law Firm', isActive: true, lastLoginAt: daysAgo(1), createdDaysAgo: 30, locked: true }),
  previewUser(7, { fullName: 'Nadia Rehman', email: 'nadia.manager@demolaw.synaprule.local', role: RoleName.MANAGER, tenantName: 'Demo Law Firm', isActive: false, lastLoginAt: null, createdDaysAgo: 12 }),
];

/**
 * Budget consumption (needs `GET /api/v1/governance/settings` returning `spentToday` / `spentMonth`
 * from `ai_usage_log`, per `AiGovernanceSettingsDtoSchema`).
 */
export interface PreviewBudgetUsage {
  spentToday: number;
  spentMonth: number;
  /** Daily spend for the trailing 14 days, oldest first. */
  dailySpend: number[];
}

const SPEND_PATTERN = [0.42, 0.55, 0.61, 0.38, 0.29, 0.66, 0.72, 0.58, 0.49, 0.81, 0.77, 0.64, 0.7, 0.86];
const PATTERN_MEAN = SPEND_PATTERN.reduce((a, b) => a + b, 0) / SPEND_PATTERN.length;

/**
 * Internally consistent synthetic spend: a run rate of ~90% of the monthly budget, today's
 * spend equals the last day of the series, and month-to-date is the sum of this month's days.
 */
export function previewBudgetUsage(budgetDaily: number, budgetMonthly: number, today = new Date()): PreviewBudgetUsage {
  const base = (budgetMonthly > 0 ? budgetMonthly / 30 : budgetDaily) * 0.9;
  const spendOn = (daysAgo: number) => {
    const p = SPEND_PATTERN[(SPEND_PATTERN.length - 1 - (daysAgo % SPEND_PATTERN.length)) % SPEND_PATTERN.length]!;
    return Math.round(((base * p) / PATTERN_MEAN) * 100) / 100;
  };
  const dailySpend = SPEND_PATTERN.map((_, i) => spendOn(SPEND_PATTERN.length - 1 - i));
  let spentMonth = 0;
  for (let d = 0; d < today.getDate(); d += 1) spentMonth += spendOn(d);
  return {
    spentToday: spendOn(0),
    spentMonth: Math.round(spentMonth * 100) / 100,
    dailySpend,
  };
}
