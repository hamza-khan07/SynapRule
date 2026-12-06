import type { NextFunction, Request, Response } from 'express';
import type { LoginRequest, LoginResponse } from '@synaprule/shared';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { TenancyIdentityService } from './service.js';
import { SESSION_COOKIE_NAME } from './session-store.js';

const COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface TenancyIdentityControllerOptions {
  service: TenancyIdentityService;
  cookieSecure: boolean;
}

/**
 * HTTP controller for `/auth/login`, `/auth/logout`, and `/auth/me` (`/me`).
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
      res.status(200).json({ user: req.auth.user });
    } catch (err) {
      next(err);
    }
  };
}
