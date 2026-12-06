import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Passport } from 'passport';
import { Strategy as JwtStrategy } from 'passport-jwt';
import type { RoleName } from '@synaprule/shared';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors/app-error.js';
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

export interface AuthMiddlewareOptions {
  service: TenancyIdentityService;
  jwtSecret: string;
}

export interface AuthMiddleware {
  authenticate: RequestHandler;
  requireRole: (...allowedRoles: RoleName[]) => RequestHandler;
}

function extractSessionCookie(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const token = cookies?.[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token.length > 0 ? token : null;
}

/**
 * Configures Passport-JWT cookie authentication (`FR-C.1`) with sliding Redis sessions
 * (`SE-11`) and role-based access control (`FR-C.3`).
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

  const requireRole = (...allowedRoles: RoleName[]): RequestHandler => {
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
  };

  return {
    authenticate,
    requireRole,
  };
}
