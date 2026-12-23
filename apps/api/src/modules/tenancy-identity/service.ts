import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  DomainEventTypes,
  Language,
  RoleName,
  TenantStatus,
  createDomainEvent,
  type AuthUserDto,
  type CreateTenantRequest,
  type CreateUserRequest,
  type DomainEventBusPort,
  type TeamDto,
  type TenantDto,
  type UpdateMyPreferencesRequest,
  type UpdateUserRequest,
  type UserDto,
} from '@synaprule/shared';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import { PLATFORM_TENANT_SLUG } from './middleware.js';
import type {
  ActiveAuthUserRecord,
  CreateTenantWithAdminResult,
  TenancyIdentityRepository,
} from './repository.js';
import type { SessionStore } from './session-store.js';

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;
export const DEFAULT_SESSION_INACTIVITY_MINUTES = 30;
export const PASSWORD_BCRYPT_COST = 12;
const JWT_MAX_LIFETIME_SECONDS = 12 * 60 * 60;

// Constant-time dummy bcrypt cost-12 hash used when an email is not found.
const DUMMY_BCRYPT_HASH = '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';

export interface SessionJwtPayload {
  sub: string;
  tid: string;
  role: RoleName;
  tv: number;
  sid: string;
}

export interface AuthenticatedPrincipal {
  user: AuthUserDto;
  sessionId: string;
}

export interface LoginResult {
  token: string;
  user: AuthUserDto;
  expiresAt: string;
}

/** Latest successful sign-in (ISO timestamp) per user id for one tenant. */
export type LastLoginProvider = (tenantId: string) => Promise<Map<string, string>>;

export interface TenancyIdentityServiceDeps {
  repository: TenancyIdentityRepository;
  sessionStore: SessionStore;
  eventBus: DomainEventBusPort;
  jwtSecret: string;
  sessionInactivityMinutes?: number;
  now?: () => Date;
}

function toAuthUserDto(record: ActiveAuthUserRecord): AuthUserDto {
  return {
    id: record.id,
    tenantId: record.tenantId,
    tenantSlug: record.tenantSlug,
    email: record.email,
    fullName: record.fullName,
    role: record.role,
    teamId: record.teamId,
    language: record.language,
    tokenVersion: record.tokenVersion,
  };
}

/**
 * Handles email/password authentication, 5-attempt 15-minute account lockout,
 * JWT issuance, and Redis sliding session verification (`FR-C.1`, `FR-C.2`, `SE-11`).
 */
export class TenancyIdentityService {
  private readonly sessionTtlSeconds: number;
  private readonly now: () => Date;
  private lastLoginProvider?: LastLoginProvider;

  constructor(private readonly deps: TenancyIdentityServiceDeps) {
    const minutes = deps.sessionInactivityMinutes ?? DEFAULT_SESSION_INACTIVITY_MINUTES;
    this.sessionTtlSeconds = minutes * 60;
    this.now = deps.now ?? (() => new Date());
  }

  public async login(email: string, password: string): Promise<LoginResult> {
    const lookup = await this.deps.repository.lookupUserByEmail(email);

    if (!lookup) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (lookup.tenantStatus !== TenantStatus.ACTIVE) {
      throw new ForbiddenError('Tenant workspace is suspended', 'TENANT_SUSPENDED');
    }

    if (!lookup.isActive) {
      throw new UnauthorizedError('User account is disabled', 'ACCOUNT_DISABLED');
    }

    const currentTime = this.now();
    if (lookup.lockedUntil !== null && lookup.lockedUntil > currentTime) {
      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.AUTH_LOGIN_FAILED,
          tenantId: lookup.tenantId,
          actorUserId: lookup.id,
          payload: {
            userId: lookup.id,
            failedAttempts: lookup.failedLoginAttempts,
          },
        }),
      );
      throw new AppError({
        statusCode: 423,
        code: 'ACCOUNT_LOCKED',
        message: 'Account is temporarily locked due to repeated failed login attempts',
      });
    }

    const passwordMatches = await bcrypt.compare(password, lookup.passwordHash);
    if (!passwordMatches) {
      const baseAttempts =
        lookup.lockedUntil !== null && lookup.lockedUntil <= currentTime
          ? 0
          : lookup.failedLoginAttempts;
      const nextAttempts = baseAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(currentTime.getTime() + LOCKOUT_DURATION_MINUTES * 60_000)
        : null;

      await this.deps.repository.recordFailedLoginAttempt(
        lookup.tenantId,
        lookup.id,
        nextAttempts,
        lockedUntil,
      );

      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.AUTH_LOGIN_FAILED,
          tenantId: lookup.tenantId,
          actorUserId: lookup.id,
          payload: {
            userId: lookup.id,
            failedAttempts: nextAttempts,
          },
        }),
      );

      if (shouldLock && lockedUntil !== null) {
        await this.deps.eventBus.publish(
          createDomainEvent({
            type: DomainEventTypes.AUTH_ACCOUNT_LOCKED,
            tenantId: lookup.tenantId,
            actorUserId: lookup.id,
            payload: {
              userId: lookup.id,
              lockedUntil: lockedUntil.toISOString(),
              failedAttempts: nextAttempts,
            },
          }),
        );
        throw new AppError({
          statusCode: 423,
          code: 'ACCOUNT_LOCKED',
          message: 'Account locked for 15 minutes after 5 consecutive failed login attempts',
        });
      }

      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (lookup.failedLoginAttempts > 0 || lookup.lockedUntil !== null) {
      await this.deps.repository.resetLoginFailures(lookup.tenantId, lookup.id);
    }

    const activeUser = await this.deps.repository.getActiveUserById(lookup.tenantId, lookup.id);
    if (!activeUser || !activeUser.isActive || activeUser.tenantStatus !== TenantStatus.ACTIVE) {
      throw new UnauthorizedError('User account is not active', 'ACCOUNT_DISABLED');
    }

    const user = toAuthUserDto(activeUser);
    const sessionId = crypto.randomUUID();

    await this.deps.sessionStore.createSession(
      {
        sessionId,
        userId: user.id,
        tenantId: user.tenantId,
        role: user.role,
        tokenVersion: user.tokenVersion,
        createdAt: currentTime.toISOString(),
      },
      this.sessionTtlSeconds,
    );

    const jwtPayload: SessionJwtPayload = {
      sub: user.id,
      tid: user.tenantId,
      role: user.role,
      tv: user.tokenVersion,
      sid: sessionId,
    };

    const token = jwt.sign(jwtPayload, this.deps.jwtSecret, {
      algorithm: 'HS256',
      expiresIn: JWT_MAX_LIFETIME_SECONDS,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.AUTH_LOGIN_SUCCEEDED,
        tenantId: user.tenantId,
        actorUserId: user.id,
        payload: {
          userId: user.id,
          role: user.role,
        },
      }),
    );

    const expiresAt = new Date(currentTime.getTime() + this.sessionTtlSeconds * 1000).toISOString();
    return { token, user, expiresAt };
  }

  public async verifySessionToken(
    payload: Partial<SessionJwtPayload>,
  ): Promise<AuthenticatedPrincipal | null> {
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.tid !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.tv !== 'number'
    ) {
      return null;
    }

    const session = await this.deps.sessionStore.touchSession(payload.sid, this.sessionTtlSeconds);
    if (!session || session.userId !== payload.sub || session.tenantId !== payload.tid) {
      return null;
    }

    const activeUser = await this.deps.repository.getActiveUserById(payload.tid, payload.sub);
    if (
      !activeUser ||
      !activeUser.isActive ||
      activeUser.tenantStatus !== TenantStatus.ACTIVE ||
      activeUser.tokenVersion !== payload.tv
    ) {
      await this.deps.sessionStore.deleteSession(payload.sid);
      return null;
    }

    return {
      user: toAuthUserDto(activeUser),
      sessionId: payload.sid,
    };
  }

  public async logout(sessionId: string): Promise<void> {
    await this.deps.sessionStore.deleteSession(sessionId);
  }

  public async listTenants(): Promise<TenantDto[]> {
    return this.deps.repository.listTenants();
  }

  public async getTenantById(tenantId: string): Promise<TenantDto> {
    const tenant = await this.deps.repository.getTenantById(tenantId);
    if (!tenant) {
      throw new NotFoundError('Tenant not found');
    }
    return tenant;
  }

  /** Supplies `UserDto.lastLoginAt` from the audit ledger without querying its tables here. */
  public setLastLoginProvider(provider: LastLoginProvider): void {
    this.lastLoginProvider = provider;
  }

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return this.withLastLogin(await this.deps.repository.listUsersByTenant(tenantId));
  }

  /** Ids of active users holding any of `roles` in the tenant. */
  public async listActiveUserIdsByRole(tenantId: string, roles: RoleName[]): Promise<string[]> {
    const users = await this.deps.repository.listUsersByTenant(tenantId);
    return users.filter((u) => u.isActive && roles.includes(u.role)).map((u) => u.id);
  }

  private async withLastLogin(users: UserDto[]): Promise<UserDto[]> {
    const provider = this.lastLoginProvider;
    if (!provider || users.length === 0) {
      return users;
    }
    const tenantIds = Array.from(new Set(users.map((u) => u.tenantId)));
    const lastLogins = new Map(
      (await Promise.all(tenantIds.map((id) => provider(id)))).flatMap((m) => Array.from(m)),
    );
    return users.map((u) => ({ ...u, lastLoginAt: lastLogins.get(u.id) ?? u.lastLoginAt ?? null }));
  }

  public async listAllNonPlatformUsers(): Promise<UserDto[]> {
    if (!this.deps.repository.listAllNonPlatformUsers) {
      return [];
    }
    return this.withLastLogin(await this.deps.repository.listAllNonPlatformUsers());
  }

  public async listTeamsByTenant(tenantId: string): Promise<TeamDto[]> {
    if (!this.deps.repository.listTeamsByTenant) {
      return [];
    }
    return this.deps.repository.listTeamsByTenant(tenantId);
  }

  public async createUser(actor: AuthUserDto, input: CreateUserRequest): Promise<UserDto> {
    if (input.role === RoleName.PLATFORM_SUPER_ADMIN) {
      throw new ForbiddenError('Cannot assign PLATFORM_SUPER_ADMIN via workspace user management');
    }
    if (!this.deps.repository.createUser) {
      throw new Error('User creation is not supported by repository');
    }

    let targetTenantId = actor.tenantId;
    if (actor.role === RoleName.PLATFORM_SUPER_ADMIN) {
      if (!input.tenantId) {
        throw new BadRequestError('tenantId is required when creating a user as Super Admin');
      }
      const targetTenant = await this.deps.repository.getTenantById(input.tenantId);
      if (!targetTenant) {
        throw new NotFoundError('Target tenant not found');
      }
      if (targetTenant.slug === PLATFORM_TENANT_SLUG) {
        throw new BadRequestError('Cannot add workspace users to platform tenant');
      }
      targetTenantId = targetTenant.id;
    } else if (input.tenantId && input.tenantId !== actor.tenantId) {
      throw new ForbiddenError('Cross-tenant user creation is prohibited', 'CROSS_TENANT_ACCESS');
    }

    const passwordHash = await bcrypt.hash(input.password, PASSWORD_BCRYPT_COST);
    const created = await this.deps.repository.createUser({
      tenantId: targetTenantId,
      email: input.email,
      fullName: input.fullName,
      passwordHash,
      role: input.role,
      teamId: input.teamId ?? null,
      language: input.language ?? Language.EN,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.USER_CREATED,
        tenantId: created.tenantId,
        actorUserId: actor.id,
        payload: {
          userId: created.id,
          role: created.role,
          teamId: created.teamId,
        },
      }),
    );

    return created;
  }

  public async updateUser(
    actor: AuthUserDto,
    targetUserId: string,
    input: UpdateUserRequest,
  ): Promise<UserDto> {
    if (input.role === RoleName.PLATFORM_SUPER_ADMIN) {
      throw new ForbiddenError('Cannot assign PLATFORM_SUPER_ADMIN role');
    }
    if (actor.id === targetUserId && input.isActive === false) {
      throw new BadRequestError('You cannot deactivate your own account', undefined, 'SELF_DEACTIVATE');
    }
    if (!this.deps.repository.updateUser) {
      throw new Error('User updates are not supported by repository');
    }

    let targetTenantId = actor.tenantId;
    if (actor.role === RoleName.PLATFORM_SUPER_ADMIN) {
      const resolvedTenantId = this.deps.repository.findNonPlatformUserTenantId
        ? await this.deps.repository.findNonPlatformUserTenantId(targetUserId)
        : null;
      if (!resolvedTenantId) {
        throw new NotFoundError('User not found');
      }
      targetTenantId = resolvedTenantId;
    }

    const result = await this.deps.repository.updateUser({
      tenantId: targetTenantId,
      userId: targetUserId,
      fullName: input.fullName,
      role: input.role,
      teamId: input.teamId,
      isActive: input.isActive,
      language: input.language,
    });
    if (!result) {
      throw new NotFoundError('User not found');
    }

    if (input.role !== undefined && input.role !== result.previous.role) {
      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.USER_ROLE_CHANGED,
          tenantId: targetTenantId,
          actorUserId: actor.id,
          payload: {
            userId: result.updated.id,
            previousRole: result.previous.role,
            newRole: result.updated.role,
            tokenVersion: result.newTokenVersion,
          },
        }),
      );
    }

    if (input.isActive === false && result.previous.isActive) {
      await this.deps.eventBus.publish(
        createDomainEvent({
          type: DomainEventTypes.USER_DEACTIVATED,
          tenantId: targetTenantId,
          actorUserId: actor.id,
          payload: {
            userId: result.updated.id,
            tokenVersion: result.newTokenVersion,
          },
        }),
      );
    }

    return result.updated;
  }

  public async updateMyProfile(
    actor: AuthUserDto,
    input: UpdateMyPreferencesRequest,
  ): Promise<AuthUserDto> {
    if (this.deps.repository.updateMyProfile) {
      const updated = await this.deps.repository.updateMyProfile(actor.tenantId, actor.id, input);
      if (!updated) {
        throw new NotFoundError('User not found');
      }
      return updated;
    }
    if (
      this.deps.repository.updateUserLanguage &&
      input.language !== undefined &&
      input.fullName === undefined &&
      input.email === undefined
    ) {
      const updated = await this.deps.repository.updateUserLanguage(
        actor.tenantId,
        actor.id,
        input.language,
      );
      if (!updated) {
        throw new NotFoundError('User not found');
      }
      return updated;
    }
    throw new Error('User profile updates are not supported by repository');
  }

  public async updateMyLanguage(actor: AuthUserDto, language: Language): Promise<AuthUserDto> {
    return this.updateMyProfile(actor, { language });
  }

  public async createTenant(
    actor: AuthUserDto,
    input: CreateTenantRequest,
  ): Promise<CreateTenantWithAdminResult> {
    if (input.slug === PLATFORM_TENANT_SLUG) {
      throw new BadRequestError(
        'Reserved slug "platform" cannot be created',
        undefined,
        'RESERVED_SLUG',
      );
    }

    const adminPasswordHash = await bcrypt.hash(input.adminPassword, PASSWORD_BCRYPT_COST);
    const created = await this.deps.repository.createTenantWithAdmin({
      name: input.name,
      slug: input.slug,
      domain: input.domain,
      sector: input.sector,
      budgetDaily: input.budgetDaily,
      budgetMonthly: input.budgetMonthly,
      confidenceThreshold: input.confidenceThreshold,
      dataSovereign: input.dataSovereign,
      adminEmail: input.adminEmail,
      adminName: input.adminName,
      adminPasswordHash,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.TENANT_CREATED,
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        payload: {
          createdTenantId: created.tenant.id,
          slug: created.tenant.slug,
          domain: created.tenant.domain,
        },
      }),
    );

    return created;
  }

  public async updateTenantStatus(
    actor: AuthUserDto,
    targetTenantId: string,
    newStatus: TenantStatus,
    reason?: string,
  ): Promise<TenantDto> {
    const existing = await this.deps.repository.getTenantById(targetTenantId);
    if (!existing) {
      throw new NotFoundError('Tenant not found');
    }

    if (existing.slug === PLATFORM_TENANT_SLUG && newStatus === TenantStatus.SUSPENDED) {
      throw new BadRequestError(
        'Cannot suspend the platform system tenant',
        undefined,
        'PLATFORM_TENANT_IMMUTABLE',
      );
    }

    if (existing.status === newStatus) {
      throw new ConflictError(`Tenant is already ${newStatus}`, undefined, 'INVALID_TENANT_STATUS');
    }

    const updated = await this.deps.repository.updateTenantStatus(targetTenantId, newStatus);
    if (!updated) {
      throw new NotFoundError('Tenant not found');
    }

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.TENANT_STATUS_CHANGED,
        tenantId: actor.tenantId,
        actorUserId: actor.id,
        payload: {
          targetTenantId: updated.id,
          previousStatus: existing.status,
          newStatus: updated.status,
          ...(reason !== undefined ? { reason } : {}),
        },
      }),
    );

    return updated;
  }
}
