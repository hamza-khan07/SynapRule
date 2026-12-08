import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Passport } from 'passport';
import { Strategy as JwtStrategy } from 'passport-jwt';
import { RoleName, UuidSchema } from '@synaprule/shared';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import type {
  AuthenticatedPrincipal,
  SessionJwtPayload,
  TenancyIdentityService,
} from './service.js';
import { SESSION_COOKIE_NAME } from './session-store.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthenticatedPrincipal;
    }
  }
}

export const PLATFORM_TENANT_SLUG = 'platform';

export type NavigationMenuKey =
  | 'agent-home'
  | 'task-check'
  | 'ask-policy'
  | 'policy-packs'
  | 'rules-studio'
  | 'users-roles'
  | 'ai-governance'
  | 'reviewer-queue'
  | 'analytics'
  | 'audit-console'
  | 'tenants'
  | 'developer-portal';

/**
 * Role-filtered navigation menus (`FR-C.3`, SRDS Table 2.1 & Table 3.14).
 */
export const ROLE_ALLOWED_MENUS: Record<RoleName, readonly NavigationMenuKey[]> = {
  [RoleName.PLATFORM_SUPER_ADMIN]: ['tenants', 'users-roles', 'ai-governance'],
  [RoleName.TENANT_ADMIN]: ['policy-packs', 'rules-studio', 'users-roles', 'ai-governance'],
  [RoleName.COMPLIANCE_OFFICER]: ['reviewer-queue', 'policy-packs', 'analytics'],
  [RoleName.FRONTLINE_AGENT]: ['agent-home', 'task-check', 'ask-policy'],
  [RoleName.MANAGER]: ['analytics', 'users-roles'],
  [RoleName.AUDITOR]: ['audit-console'],
  [RoleName.INTEGRATION_DEVELOPER]: ['developer-portal'],
};

export function getAllowedMenusForRole(role: RoleName): readonly NavigationMenuKey[] {
  return ROLE_ALLOWED_MENUS[role];
}

export interface RequireTenantOptions {
  /** Route parameter name carrying a target tenant UUID (e.g., `'tenantId'`). */
  paramKey?: string;
  /** Header name carrying a target tenant UUID (defaults to `'x-tenant-id'`). */
  headerKey?: string;
  /** Allows `PLATFORM_SUPER_ADMIN` from `'platform'` tenant to access a target `tenantId`. */
  allowPlatformSuperAdmin?: boolean;
  /** Restricts endpoint strictly to the reserved `'platform'` system tenant. */
  requirePlatformTenant?: boolean;
  /** Blocks `'platform'` system tenant from tenant-content endpoints (SRDS Table 2.1). */
  excludePlatformTenant?: boolean;
}

export interface AuthMiddlewareOptions {
  service: TenancyIdentityService;
  jwtSecret: string;
}

export interface AuthMiddleware {
  authenticate: RequestHandler;
  requireRole: (...allowedRoles: RoleName[]) => RequestHandler;
  requireTenant: (options?: RequireTenantOptions) => RequestHandler;
}

function extractSessionCookie(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const token = cookies?.[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token.length > 0 ? token : null;
}

function isPlatformSuperAdminPrincipal(principal: AuthenticatedPrincipal): boolean {
  return (
    principal.user.role === RoleName.PLATFORM_SUPER_ADMIN &&
    principal.user.tenantSlug === PLATFORM_TENANT_SLUG
  );
}

/**
 * Enforces authenticated tenant context, platform/workspace boundaries, and
 * cross-tenant parameter/header checks (`FR-C.3`, `SE-02`, `SE-03`).
 */
export function requireTenant(options: RequireTenantOptions = {}): RequestHandler {
  const headerKey = (options.headerKey ?? 'x-tenant-id').toLowerCase();

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    const principal = req.auth;
    const isPlatformTenant = principal.user.tenantSlug === PLATFORM_TENANT_SLUG;

    if (options.requirePlatformTenant && !isPlatformTenant) {
      next(new ForbiddenError('Platform system tenant required', 'PLATFORM_TENANT_REQUIRED'));
      return;
    }

    if (options.excludePlatformTenant && isPlatformTenant) {
      next(new ForbiddenError('Tenant workspace context required', 'TENANT_WORKSPACE_REQUIRED'));
      return;
    }

    const candidates: string[] = [];
    if (options.paramKey !== undefined) {
      const paramVal = req.params[options.paramKey];
      if (typeof paramVal === 'string' && paramVal.length > 0) {
        candidates.push(paramVal);
      }
    }

    const headerVal = req.header(headerKey);
    if (typeof headerVal === 'string' && headerVal.trim().length > 0) {
      candidates.push(headerVal.trim());
    }

    for (const targetTenantId of candidates) {
      if (!UuidSchema.safeParse(targetTenantId).success) {
        next(new BadRequestError('Invalid tenant identifier', undefined, 'INVALID_TENANT_ID'));
        return;
      }

      if (targetTenantId !== principal.user.tenantId) {
        if (options.allowPlatformSuperAdmin && isPlatformSuperAdminPrincipal(principal)) {
          continue;
        }
        next(new ForbiddenError('Cross-tenant access is forbidden', 'TENANT_MISMATCH'));
        return;
      }
    }

    next();
  };
}

/**
 * Standalone RBAC role check middleware (`FR-C.3`, `SE-02`).
 */
export function requireRole(...allowedRoles: RoleName[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.auth.user.role)) {
      next(new ForbiddenError('Insufficient role permissions'));
      return;
    }
    next();
  };
}

/**
 * Configures Passport-JWT cookie authentication (`FR-C.1`) with sliding Redis sessions
 * (`SE-11`), RBAC `requireRole`, and `requireTenant` (`FR-C.3`).
 */
export function createAuthMiddleware(options: AuthMiddlewareOptions): AuthMiddleware {
  const passport = new Passport();

  passport.use(
    'synaprule-jwt',
    new JwtStrategy(
      {
        jwtFromRequest: extractSessionCookie,
        secretOrKey: options.jwtSecret,
        algorithms: ['HS256'],
      },
      (payload: Partial<SessionJwtPayload>, done) => {
        options.service
          .verifySessionToken(payload)
          .then((principal) => {
            if (!principal) {
              done(null, false);
              return;
            }
            done(null, principal);
          })
          .catch((err: unknown) => {
            done(err);
          });
      },
    ),
  );

  const authenticate: RequestHandler = (req: Request, res: Response, next: NextFunction): void => {
    passport.authenticate(
      'synaprule-jwt',
      { session: false },
      (err: unknown, principal: AuthenticatedPrincipal | false | undefined) => {
        if (err) {
          next(err);
          return;
        }
        if (!principal) {
          next(new UnauthorizedError('Authentication required'));
          return;
        }
        req.auth = principal;
        next();
      },
    )(req, res, next);
  };

  return {
    authenticate,
    requireRole,
    requireTenant,
  };
}
