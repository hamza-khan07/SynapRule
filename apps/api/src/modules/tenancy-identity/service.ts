import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  DomainEventTypes,
  RoleName,
  TenantStatus,
  createDomainEvent,
  type AuthUserDto,
  type DomainEventBusPort,
  type TenantDto,
  type UserDto,
} from '@synaprule/shared';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import type { ActiveAuthUserRecord, TenancyIdentityRepository } from './repository.js';
import type { SessionStore } from './session-store.js';

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;
export const DEFAULT_SESSION_INACTIVITY_MINUTES = 30;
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

  public async listUsersByTenant(tenantId: string): Promise<UserDto[]> {
    return this.deps.repository.listUsersByTenant(tenantId);
  }
}
