import type { NextFunction, Request, Response } from 'express';
import { AskPolicyRequestSchema, SubmitCoachingCheckRequestSchema } from '@synaprule/shared';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { CoachingService } from './service.js';

function requireParam(req: Request, key: string): string {
  const value = req.params[key];
  if (typeof value !== 'string') {
    throw new UnauthorizedError(`Missing route parameter ${key}`);
  }
  return value;
}

function requireAuthUser(req: Request) {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.auth.user;
}

/**
 * HTTP controllers for `/api/v1/checks/*` and `/api/v1/coaching/ask` (`FR-5.1`, `FR-5.6`, `FR-5.7`).
 */
export class CoachingController {
  constructor(private readonly service: CoachingService) {}

  public submitCheck = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const body = SubmitCoachingCheckRequestSchema.parse(req.body);
      const result = await this.service.submitCheck(user.tenantId, user.id, body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public listChecks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const mine = req.query.mine === 'true';
      const raw = req.query.limit;
      const parsedLimit =
        typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : 20;
      const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 20;
      const items = await this.service.listChecks(user.tenantId, {
        userId: mine ? user.id : undefined,
        limit,
      });
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  };

  public getCheck = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const checkId = requireParam(req, 'checkId');
      const result = await this.service.getCheckById(user.tenantId, checkId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public askPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const body = AskPolicyRequestSchema.parse(req.body);
      const result = await this.service.askPolicy(user.tenantId, user.id, body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
