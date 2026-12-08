import type { NextFunction, Request, Response } from 'express';
import {
  TenantStatus,
  type CreateTenantRequest,
  type CreateUserRequest,
  type LoginRequest,
  type LoginResponse,
  type UpdateMyPreferencesRequest,
  type UpdateTenantStatusRequest,
  type UpdateUserRequest,
} from '@synaprule/shared';
import { BadRequestError, UnauthorizedError } from '../../shared/errors/app-error.js';
import { getAllowedMenusForRole } from './middleware.js';
import type { TenancyIdentityService } from './service.js';
import { SESSION_COOKIE_NAME } from './session-store.js';

const COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function extractTenantIdParam(req: Request): string {
  const value = req.params.tenantId;
  if (typeof value !== 'string' || value.length === 0) {
    throw new BadRequestError('Tenant identifier required', undefined, 'INVALID_TENANT_ID');
  }
  return value;
}

export interface TenancyIdentityControllerOptions {
  service: TenancyIdentityService;
  cookieSecure: boolean;
}

/**
 * HTTP controller for `/auth/*`, `/me`, `/tenants/*`, and `/users`.
 */
export class TenancyIdentityController {
  constructor(private readonly options: TenancyIdentityControllerOptions) {}

  public login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body as LoginRequest;
      const result = await this.options.service.login(email, password);

      res.cookie(SESSION_COOKIE_NAME, result.token, {
        httpOnly: true,
        secure: this.options.cookieSecure,
        sameSite: 'lax',
        path: '/',
        maxAge: COOKIE_MAX_AGE_MS,
      });

      const responseBody: LoginResponse = {
        user: result.user,
        expiresAt: result.expiresAt,
      };
      res.status(200).json(responseBody);
    } catch (err) {
      next(err);
    }
  };

  public logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      await this.options.service.logout(req.auth.sessionId);

      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        secure: this.options.cookieSecure,
        sameSite: 'lax',
        path: '/',
      });

      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  };

  public me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      res.status(200).json({
        user: req.auth.user,
        allowedMenus: getAllowedMenusForRole(req.auth.user.role),
      });
    } catch (err) {
      next(err);
    }
  };

  public listTenants = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const items = await this.options.service.listTenants();
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public getTenant = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = extractTenantIdParam(req);
      const tenant = await this.options.service.getTenantById(tenantId);
      res.status(200).json({ tenant });
    } catch (err) {
      next(err);
    }
  };

  public createTenant = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const body = req.body as CreateTenantRequest;
      const created = await this.options.service.createTenant(req.auth.user, body);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  };

  public suspendTenant = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const tenantId = extractTenantIdParam(req);
      const body = (req.body as { reason?: string } | undefined) ?? {};
      const tenant = await this.options.service.updateTenantStatus(
        req.auth.user,
        tenantId,
        TenantStatus.SUSPENDED,
        body.reason,
      );
      res.status(200).json({ tenant });
    } catch (err) {
      next(err);
    }
  };

  public reactivateTenant = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const tenantId = extractTenantIdParam(req);
      const body = (req.body as { reason?: string } | undefined) ?? {};
      const tenant = await this.options.service.updateTenantStatus(
        req.auth.user,
        tenantId,
        TenantStatus.ACTIVE,
        body.reason,
      );
      res.status(200).json({ tenant });
    } catch (err) {
      next(err);
    }
  };

  public updateTenantStatus = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const tenantId = extractTenantIdParam(req);
      const body = req.body as UpdateTenantStatusRequest;
      const tenant = await this.options.service.updateTenantStatus(
        req.auth.user,
        tenantId,
        body.status,
        body.reason,
      );
      res.status(200).json({ tenant });
    } catch (err) {
      next(err);
    }
  };

  public listUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const items = await this.options.service.listUsersByTenant(req.auth.user.tenantId);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public listAdminUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const items = await this.options.service.listAllNonPlatformUsers();
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public createUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const body = req.body as CreateUserRequest;
      const user = await this.options.service.createUser(req.auth.user, body);
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  };

  public updateUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const userId = req.params.userId;
      if (typeof userId !== 'string' || userId.length === 0) {
        throw new BadRequestError('User identifier required', undefined, 'INVALID_USER_ID');
      }
      const body = req.body as UpdateUserRequest;
      const user = await this.options.service.updateUser(req.auth.user, userId, body);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  };

  public listTeams = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const items = await this.options.service.listTeamsByTenant(req.auth.user.tenantId);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const body = req.body as UpdateMyPreferencesRequest;
      const user = await this.options.service.updateMyLanguage(req.auth.user, body.language);
      res.status(200).json({
        user,
        allowedMenus: getAllowedMenusForRole(user.role),
      });
    } catch (err) {
      next(err);
    }
  };
}
