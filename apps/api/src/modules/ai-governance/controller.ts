import type { NextFunction, Request, Response } from 'express';
import {
  DomainEventTypes,
  RoleName,
  UuidSchema,
  createDomainEvent,
  type DomainEventBusPort,
  type UpdateAiGovernanceSettingsRequest,
} from '@synaprule/shared';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import type { CostGovernor } from './cost-governor.js';

function resolveTargetTenantId(req: Request): string {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  const queryTenant = typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : '';
  if (req.auth.user.role === RoleName.PLATFORM_SUPER_ADMIN) {
    if (!queryTenant) {
      throw new BadRequestError('tenantId query parameter is required for Super Admin');
    }
    const parsed = UuidSchema.safeParse(queryTenant);
    if (!parsed.success) {
      throw new BadRequestError('Invalid tenantId query parameter');
    }
    return parsed.data;
  }

  if (queryTenant && queryTenant !== req.auth.user.tenantId) {
    throw new ForbiddenError('Cross-tenant access denied', 'CROSS_TENANT_ACCESS');
  }
  return req.auth.user.tenantId;
}

/**
 * HTTP controller for `/api/v1/governance/*` (`FR-4.2`, `UC-03`).
 */
export class AiGovernanceController {
  constructor(
    private readonly costGovernor: CostGovernor,
    private readonly eventBus?: DomainEventBusPort,
  ) {}

  public getSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const targetTenantId = resolveTargetTenantId(req);
      const settings = await this.costGovernor.getGovernanceSettings(targetTenantId);
      res.status(200).json({ settings });
    } catch (err) {
      next(err);
    }
  };

  public updateSettings = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const targetTenantId = resolveTargetTenantId(req);
      const body = req.body as UpdateAiGovernanceSettingsRequest;
      const settings = await this.costGovernor.updateGovernanceSettings(targetTenantId, body);

      if (this.eventBus) {
        await this.eventBus.publish(
          createDomainEvent({
            type: DomainEventTypes.GOVERNANCE_SETTINGS_UPDATED,
            tenantId: targetTenantId,
            actorUserId: req.auth.user.id,
            payload: {
              budgetDaily: settings.budgetDaily,
              budgetMonthly: settings.budgetMonthly,
              confidenceThreshold: settings.confidenceThreshold,
              dataSovereign: settings.dataSovereign,
            },
          }),
        );
      }

      res.status(200).json({ settings });
    } catch (err) {
      next(err);
    }
  };

  public getUsage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const targetTenantId = resolveTargetTenantId(req);
      const raw = req.query.days;
      const parsedDays =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string'
            ? Number.parseInt(raw, 10)
            : 14;
      const days = Number.isFinite(parsedDays) ? Math.min(90, Math.max(1, parsedDays)) : 14;
      const usage = await this.costGovernor.getDailySpendSeries(targetTenantId, days);
      res.status(200).json(usage);
    } catch (err) {
      next(err);
    }
  };
}
