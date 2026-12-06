import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import type { ApiErrorResponse } from '@synaprule/shared';
import { AppError, BadRequestError, NotFoundError } from '../errors/app-error.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

function resolveRequestId(req: Request): string {
  const existing = req.requestId;
  if (typeof existing === 'string' && SAFE_REQUEST_ID_RE.test(existing)) {
    return existing;
  }
  const incoming = req.header('x-request-id');
  if (typeof incoming === 'string' && SAFE_REQUEST_ID_RE.test(incoming.trim())) {
    return incoming.trim();
  }
  return crypto.randomUUID();
}

/**
 * Assigns a correlation `X-Request-Id` to every request and response.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = resolveRequestId(req);
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export interface RequestValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

function formatZodIssues(err: ZodError): Array<{ path: string; message: string }> {
  return err.issues.map((issue) => ({
    path: issue.path.join('.') || 'root',
    message: issue.message,
  }));
}

/**
 * Validates `req.body`, `req.query`, and/or `req.params` using Zod schemas.
 * Sanitizes errors so raw user input values (potential PII) are never echoed back.
 */
export function validateRequest(schemas: RequestValidationSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params) as Request['params'];
      }
      if (schemas.query) {
        const parsedQuery = schemas.query.parse(req.query);
        Object.defineProperty(req, 'query', {
          value: parsedQuery,
          configurable: true,
          enumerable: true,
          writable: true,
        });
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          new BadRequestError(
            'Request validation failed',
            { issues: formatZodIssues(err) },
            'VALIDATION_ERROR',
          ),
        );
        return;
      }
      next(err);
    }
  };
}

/**
 * Converts unmatched routes into structured `NotFoundError` responses.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
}

function isMalformedJsonError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const maybeBodyErr = err as SyntaxError & { status?: number; type?: string };
  return maybeBodyErr.status === 400 || maybeBodyErr.type === 'entity.parse.failed';
}

/**
 * Global Express error middleware. Never exposes stack traces or raw internal errors.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = resolveRequestId(req);
  res.setHeader('X-Request-Id', requestId);

  if (err instanceof AppError) {
    const body: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ApiErrorResponse = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        requestId,
        details: { issues: formatZodIssues(err) },
      },
    };
    res.status(400).json(body);
    return;
  }

  if (isMalformedJsonError(err)) {
    const body: ApiErrorResponse = {
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
        requestId,
      },
    };
    res.status(400).json(body);
    return;
  }

  const body: ApiErrorResponse = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId,
    },
  };
  res.status(500).json(body);
}
