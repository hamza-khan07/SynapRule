import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  Language,
  RoleName,
  SectorType,
  TenantStatus,
  type AuthUserDto,
  type TeamDto,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import { withTenantTransaction, type TenantDbOptions } from '../../shared/db/prisma.js';
import { ConflictError } from '../../shared/errors/app-error.js';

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

export interface CreateTenantWithAdminInput {
  name: string;
  slug: string;
  domain: string;
  sector: SectorType;
  budgetDaily: number;
  budgetMonthly: number;
  confidenceThreshold: number;
  dataSovereign: boolean;
  adminEmail: string;
  adminName: string;
  adminPasswordHash: string;
}

export interface CreateTenantWithAdminResult {
  tenant: TenantDto;
  adminUser: UserDto;
}

export interface CreateUserRepoInput {
  tenantId: string;
  email: string;
  fullName: string;
  passwordHash: string;
  role: RoleName;
  teamId: string | null;
  language: Language;
}

export interface UpdateUserRepoInput {
  tenantId: string;
  userId: string;
  fullName?: string;
  role?: RoleName;
  teamId?: string | null;
  isActive?: boolean;
  language?: Language;
}

export interface UpdateMyProfileInput {
  fullName?: string;
  email?: string;
  language?: Language;
}

export interface UpdateUserRepoResult {
  previous: UserDto;
  updated: UserDto;
  newTokenVersion: number;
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
  createTenantWithAdmin(input: CreateTenantWithAdminInput): Promise<CreateTenantWithAdminResult>;
  updateTenantStatus(tenantId: string, status: TenantStatus): Promise<TenantDto | null>;
  listUsersByTenant(tenantId: string): Promise<UserDto[]>;
  listAllNonPlatformUsers?(): Promise<UserDto[]>;
  createUser?(input: CreateUserRepoInput): Promise<UserDto>;
  updateUser?(input: UpdateUserRepoInput): Promise<UpdateUserRepoResult | null>;
  findNonPlatformUserTenantId?(userId: string): Promise<string | null>;
  updateUserLanguage?(tenantId: string, userId: string, language: Language): Promise<AuthUserDto | null>;
  updateMyProfile?(
    tenantId: string,
    userId: string,
    input: UpdateMyProfileInput,
  ): Promise<AuthUserDto | null>;
  listTeamsByTenant?(tenantId: string): Promise<TeamDto[]>;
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

  public async createTenantWithAdmin(
    input: CreateTenantWithAdminInput,
  ): Promise<CreateTenantWithAdminResult> {
    const newTenantId = crypto.randomUUID();
    const localRole = this.dbOptions.localRole;

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (localRole !== undefined) {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE "${localRole}"`);
        }

        const adminRole = await tx.role.findUnique({
          where: { name: RoleName.TENANT_ADMIN },
          select: { id: true },
        });
        if (!adminRole) {
          throw new Error('TENANT_ADMIN role is not seeded');
        }

        const tenant = await tx.tenant.create({
          data: {
            id: newTenantId,
            name: input.name,
            slug: input.slug,
            domain: input.domain.toLowerCase(),
            sector: input.sector,
            status: TenantStatus.ACTIVE,
            budgetDaily: input.budgetDaily,
            budgetMonthly: input.budgetMonthly,
            confidenceThreshold: input.confidenceThreshold,
            dataSovereign: input.dataSovereign,
          },
        });

        await tx.$executeRaw`SELECT set_config('app.current_tenant', ${tenant.id}, true)`;

        const adminUser = await tx.user.create({
          data: {
            tenantId: tenant.id,
            roleId: adminRole.id,
            email: input.adminEmail.toLowerCase(),
            fullName: input.adminName,
            passwordHash: input.adminPasswordHash,
            language: Language.EN,
            isActive: true,
          },
        });

        return {
          tenant: {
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
          },
          adminUser: {
            id: adminUser.id,
            tenantId: adminUser.tenantId,
            email: adminUser.email,
            fullName: adminUser.fullName,
            role: RoleName.TENANT_ADMIN,
            teamId: adminUser.teamId,
            language: adminUser.language as Language,
            isActive: adminUser.isActive,
            lockedUntil: adminUser.lockedUntil ? adminUser.lockedUntil.toISOString() : null,
            createdAt: adminUser.createdAt.toISOString(),
            updatedAt: adminUser.updatedAt.toISOString(),
          },
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('Tenant slug, domain, or admin email already exists');
      }
      throw err;
    }
  }

  public async updateTenantStatus(
    tenantId: string,
    status: TenantStatus,
  ): Promise<TenantDto | null> {
    const existing = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing) {
      return null;
    }
    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { status },
    });
    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      domain: updated.domain,
      sector: updated.sector as SectorType,
      status: updated.status as TenantStatus,
      confidenceThreshold: updated.confidenceThreshold,
      budgetDaily: Number(updated.budgetDaily),
      budgetMonthly: Number(updated.budgetMonthly),
      dataSovereign: updated.dataSovereign,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const users = await tx.user.findMany({
          include: {
            role: { select: { name: true } },
            tenant: { select: { name: true } },
          },
          orderBy: { createdAt: 'asc' },
        });
        return users.map((user) => ({
          id: user.id,
          tenantId: user.tenantId,
          tenantName: user.tenant.name,
          email: user.email,
          fullName: user.fullName,
          role: user.role.name as RoleName,
          teamId: user.teamId,
          language: user.language as Language,
          isActive: user.isActive,
          lockedUntil: user.lockedUntil ? user.lockedUntil.toISOString() : null,
          lastLoginAt: null,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        }));
      },
      this.dbOptions,
    );
  }

  public async listAllNonPlatformUsers(): Promise<UserDto[]> {
    const tenants = await this.prisma.tenant.findMany({
      where: { slug: { not: 'platform' } },
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });

    const perTenant = await Promise.all(
      tenants.map((tenant) => this.listUsersByTenant(tenant.id)),
    );
    return perTenant.flat();
  }

  public async findNonPlatformUserTenantId(userId: string): Promise<string | null> {
    const tenants = await this.prisma.tenant.findMany({
      where: { slug: { not: 'platform' } },
      select: { id: true },
    });

    for (const tenant of tenants) {
      const found = await withTenantTransaction(
        this.prisma,
        tenant.id,
        async (tx) => tx.user.findUnique({ where: { id: userId }, select: { tenantId: true } }),
        this.dbOptions,
      );
      if (found) {
        return found.tenantId;
      }
    }
    return null;
  }

  public async createUser(input: CreateUserRepoInput): Promise<UserDto> {
    try {
      return await withTenantTransaction(
        this.prisma,
        input.tenantId,
        async (tx) => {
          const roleRecord = await tx.role.findUnique({
            where: { name: input.role },
            select: { id: true },
          });
          if (!roleRecord) {
            throw new Error(`Role "${input.role}" is not seeded`);
          }

          if (input.teamId) {
            const team = await tx.team.findUnique({
              where: { id: input.teamId },
              select: { id: true },
            });
            if (!team) {
              throw new ConflictError('Team not found in this tenant');
            }
          }

          const created = await tx.user.create({
            data: {
              tenantId: input.tenantId,
              roleId: roleRecord.id,
              teamId: input.teamId,
              email: input.email.toLowerCase(),
              fullName: input.fullName,
              passwordHash: input.passwordHash,
              language: input.language,
              isActive: true,
            },
            include: {
              role: { select: { name: true } },
              tenant: { select: { name: true } },
            },
          });

          return {
            id: created.id,
            tenantId: created.tenantId,
            tenantName: created.tenant.name,
            email: created.email,
            fullName: created.fullName,
            role: created.role.name as RoleName,
            teamId: created.teamId,
            language: created.language as Language,
            isActive: created.isActive,
            lockedUntil: created.lockedUntil ? created.lockedUntil.toISOString() : null,
            lastLoginAt: null,
            createdAt: created.createdAt.toISOString(),
            updatedAt: created.updatedAt.toISOString(),
          };
        },
        this.dbOptions,
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('A user with this email already exists', undefined, 'EMAIL_EXISTS');
      }
      throw err;
    }
  }

  public async updateUser(input: UpdateUserRepoInput): Promise<UpdateUserRepoResult | null> {
    return withTenantTransaction(
      this.prisma,
      input.tenantId,
      async (tx) => {
        const existing = await tx.user.findUnique({
          where: { id: input.userId },
          include: {
            role: { select: { name: true } },
            tenant: { select: { name: true } },
          },
        });
        if (!existing) {
          return null;
        }

        let roleId = existing.roleId;
        if (input.role !== undefined && input.role !== existing.role.name) {
          const roleRecord = await tx.role.findUnique({
            where: { name: input.role },
            select: { id: true },
          });
          if (!roleRecord) {
            throw new Error(`Role "${input.role}" is not seeded`);
          }
          roleId = roleRecord.id;
        }

        const roleChanged = input.role !== undefined && input.role !== existing.role.name;
        const deactivated = input.isActive === false && existing.isActive;
        const shouldBumpToken = roleChanged || deactivated;

        const saved = await tx.user.update({
          where: { id: input.userId },
          data: {
            ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
            ...(input.role !== undefined ? { roleId } : {}),
            ...(input.teamId !== undefined ? { teamId: input.teamId } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.language !== undefined ? { language: input.language } : {}),
            ...(shouldBumpToken ? { tokenVersion: { increment: 1 } } : {}),
          },
          include: {
            role: { select: { name: true } },
            tenant: { select: { name: true } },
          },
        });

        return {
          previous: {
            id: existing.id,
            tenantId: existing.tenantId,
            tenantName: existing.tenant.name,
            email: existing.email,
            fullName: existing.fullName,
            role: existing.role.name as RoleName,
            teamId: existing.teamId,
            language: existing.language as Language,
            isActive: existing.isActive,
            lockedUntil: existing.lockedUntil ? existing.lockedUntil.toISOString() : null,
            lastLoginAt: null,
            createdAt: existing.createdAt.toISOString(),
            updatedAt: existing.updatedAt.toISOString(),
          },
          updated: {
            id: saved.id,
            tenantId: saved.tenantId,
            tenantName: saved.tenant.name,
            email: saved.email,
            fullName: saved.fullName,
            role: saved.role.name as RoleName,
            teamId: saved.teamId,
            language: saved.language as Language,
            isActive: saved.isActive,
            lockedUntil: saved.lockedUntil ? saved.lockedUntil.toISOString() : null,
            lastLoginAt: null,
            createdAt: saved.createdAt.toISOString(),
            updatedAt: saved.updatedAt.toISOString(),
          },
          newTokenVersion: saved.tokenVersion,
        };
      },
      this.dbOptions,
    );
  }

  public async updateUserLanguage(
    tenantId: string,
    userId: string,
    language: Language,
  ): Promise<AuthUserDto | null> {
    return this.updateMyProfile(tenantId, userId, { language });
  }

  public async updateMyProfile(
    tenantId: string,
    userId: string,
    input: UpdateMyProfileInput,
  ): Promise<AuthUserDto | null> {
    try {
      return await withTenantTransaction(
        this.prisma,
        tenantId,
        async (tx) => {
          const existing = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
          if (!existing) return null;

          const saved = await tx.user.update({
            where: { id: userId },
            data: {
              ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
              ...(input.email !== undefined ? { email: input.email.toLowerCase() } : {}),
              ...(input.language !== undefined ? { language: input.language } : {}),
            },
            include: {
              tenant: { select: { slug: true } },
              role: { select: { name: true } },
            },
          });

          return {
            id: saved.id,
            tenantId: saved.tenantId,
            tenantSlug: saved.tenant.slug,
            email: saved.email,
            fullName: saved.fullName,
            role: saved.role.name as RoleName,
            teamId: saved.teamId,
            language: saved.language as Language,
            tokenVersion: saved.tokenVersion,
          };
        },
        this.dbOptions,
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError(
          'An account with this email already exists',
          undefined,
          'EMAIL_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listTeamsByTenant(tenantId: string): Promise<TeamDto[]> {
    return withTenantTransaction(
      this.prisma,
      tenantId,
      async (tx) => {
        const teams = await tx.team.findMany({ orderBy: { name: 'asc' } });
        return teams.map((t) => ({
          id: t.id,
          tenantId: t.tenantId,
          name: t.name,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        }));
      },
      this.dbOptions,
    );
  }
}
