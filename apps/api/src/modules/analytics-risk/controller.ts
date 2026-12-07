import type { NextFunction, Request, Response } from 'express';
import { AnalyticsKpiQuerySchema } from '@synaprule/shared';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { AnalyticsRiskService } from './service.js';

/**
 * HTTP controllers for `/api/v1/analytics/*` (`FR-9.1`, `UC-17`).
 */
export class AnalyticsRiskController {
  constructor(private readonly service: AnalyticsRiskService) {}

  public getKpis = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const query = AnalyticsKpiQuerySchema.parse(req.query);
      const kpis = await this.service.getKpis(req.auth.user.tenantId, query);
      res.status(200).json(kpis);
    } catch (err) {
      next(err);
    }
  };
}
