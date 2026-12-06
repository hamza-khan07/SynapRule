import type { PrismaClient } from '@prisma/client';
import {
  Language,
  RoleName,
  SectorType,
  TenantStatus,
  type AuthUserDto,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';

export interface AuthLookupUserRow {
  id: string;
  tenantId: string;
  tenantSlug: string;
  tenantStatus: string;
  roleName: RoleName;
  email: string;
  passwordHash: string;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  tokenVersion: number;
}

export interface ActiveAuthUserRecord extends AuthUserDto {
  isActive: boolean;
  tenantStatus: string;
}

export interface TenancyIdentityRepository {
  lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null>;
  recordFailedLoginAttempt(
    tenantId: string,
    userId: string,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void>;
  resetLoginFailures(tenantId: string, userId: string): Promise<void>;
  getActiveUserById(tenantId: string, userId: string): Promise<ActiveAuthUserRecord | null>;
  listTenants(): Promise<TenantDto[]>;
  getTenantById(tenantId: string): Promise<TenantDto | null>;
  listUsersByTenant(tenantId: string): Promise<UserDto[]>;
}

interface RawAuthLookupRow {
  id: string;
  tenant_id: string;
  tenant_slug: string;
  tenant_status: string;
  role_name: string;
  email: string;
  password_hash: string;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: Date | null;
  token_version: number;
}

/**
 * Prisma-backed tenancy-identity repository using `auth_lookup_user` for pre-auth
 * email lookup and `withTenantTransaction` (`app.current_tenant`) for all tenant-scoped reads/writes.
 */
export class PrismaTenancyIdentityRepository implements TenancyIdentityRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly dbOptions: TenantDbOptions = {},
  ) {}

  public async lookupUserByEmail(email: string): Promise<AuthLookupUserRow | null> {
    const rows = await this.prisma.$queryRaw<RawAuthLookupRow[]>`
      SELECT
        id,
        tenant_id,
        tenant_slug,
        tenant_status,
        role_name,
        email,
        password_hash,
        is_active,
        failed_login_attempts,
        locked_until,
        token_version
      FROM public.auth_lookup_user(${email})
    `;

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      id: row.id,
      tenantId: row.tenant_id,
      tenantSlug: row.tenant_slug,
      tenantStatus: row.tenant_status,
      roleName: row.role_name as RoleName,
      email: row.email,
      passwordHash: row.password_hash,
      isActive: row.is_active,
      failedLoginAttempts: row.failed_login_attempts,
      lockedUntil: row.locked_until,
      tokenVersion: row.token_version,
    };
  }

  public async recordFailedLoginAttempt(
    tenantId: string,
    userId: string,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void> {
    await withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            failedLoginAttempts,
            lockedUntil,
          },
        });
      },
      this.dbOptions,
    );
  }

  public async resetLoginFailures(tenantId: string, userId: string): Promise<void> {
    await withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
      },
      this.dbOptions,
    );
  }

  public async getActiveUserById(
    tenantId: string,
    userId: string,
  ): Promise<ActiveAuthUserRecord | null> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: {
            tenant: { select: { slug: true, status: true } },
            role: { select: { name: true } },
          },
        });

        if (!user) {
          return null;
        }

        return {
          id: user.id,
          tenantId: user.tenantId,
          tenantSlug: user.tenant.slug,
          tenantStatus: user.tenant.status,
          email: user.email,
          fullName: user.fullName,
          role: user.role.name as RoleName,
          teamId: user.teamId,
          language: user.language as Language,
          tokenVersion: user.tokenVersion,
          isActive: user.isActive,
        };
      },
      this.dbOptions,
    );
  }

  public async listTenants(): Promise<TenantDto[]> {
    const tenants = await this.prisma.tenant.findMany({
      orderBy: { createdAt: 'asc' },
    });
    return tenants.map((tenant) => ({
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      domain: tenant.domain,
      sector: tenant.sector as SectorType,
      status: tenant.status as TenantStatus,
      confidenceThreshold: tenant.confidenceThreshold,
      budgetDaily: Number(tenant.budgetDaily),
      budgetMonthly: Number(tenant.budgetMonthly),
      dataSovereign: tenant.dataSovereign,
      createdAt: tenant.createdAt.toISOString(),
      updatedAt: tenant.updatedAt.toISOString(),
    }));
  }

  public async getTenantById(tenantId: string): Promise<TenantDto | null> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) {
      return null;
    }
    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      domain: tenant.domain,
      sector: tenant.sector as SectorType,
      status: tenant.status as TenantStatus,
      confidenceThreshold: tenant.confidenceThreshold,
      budgetDaily: Number(tenant.budgetDaily),
      budgetMonthly: Number(tenant.budgetMonthly),
      dataSovereign: tenant.dataSovereign,
      createdAt: tenant.createdAt.toISOString(),
      updatedAt: tenant.updatedAt.toISOString(),
    };
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const users = await tx.user.findMany({
          include: { role: { select: { name: true } } },
          orderBy: { createdAt: 'asc' },
        });
        return users.map((user) => ({
          id: user.id,
          tenantId: user.tenantId,
          email: user.email,
          fullName: user.fullName,
          role: user.role.name as RoleName,
          teamId: user.teamId,
          language: user.language as Language,
          isActive: user.isActive,
          lockedUntil: user.lockedUntil ? user.lockedUntil.toISOString() : null,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        }));
      },
      this.dbOptions,
    );
  }
}
