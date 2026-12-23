import type { NextFunction, Request, Response } from 'express';
import {
  CaseStatusSchema,
  DomainEventTypes,
  LedgerEntriesQuerySchema,
  OverrideFlagRequestSchema,
  SeveritySchema,
  SubmitVerdictRequestSchema,
  UuidSchema,
  VerifyLedgerQuerySchema,
  createDomainEvent,
  type DomainEventBusPort,
} from '@synaprule/shared';
import { z } from 'zod';
import { ServiceUnavailableError, UnauthorizedError } from '../../shared/errors/app-error.js';
import type { LedgerService } from './ledger.service.js';
import type { OversightService } from './oversight.service.js';

export const FlagOverrideBodySchema = z.object({
  justification: z.string().trim().min(10).max(2000),
});

export const ListCasesQuerySchema = z.object({
  status: CaseStatusSchema.optional(),
  severity: SeveritySchema.optional(),
  assigneeId: UuidSchema.optional(),
});

export interface OversightAuditControllerOptions {
  ledgerService: LedgerService;
  oversightService?: OversightService;
  eventBus?: DomainEventBusPort;
}

function requireParam(req: Request, key: string): string {
  const value = req.params[key];
  if (typeof value !== 'string') {
    throw new UnauthorizedError(`Missing route parameter ${key}`);
  }
  return value;
}

/**
 * HTTP controller for `/api/v1/audit/*` (`FR-7.2`, `UC-18`) and
 * `/api/v1/oversight/*` (`FR-7.4`, `FR-7.5`, `FR-7.7`, `UC-11`, `UC-14`).
 */
export class OversightAuditController {
  constructor(private readonly options: OversightAuditControllerOptions) {}

  private getOversightService(): OversightService {
    if (!this.options.oversightService) {
      throw new ServiceUnavailableError(
        'Oversight workflow service is not configured',
        'OVERSIGHT_NOT_CONFIGURED',
      );
    }
    return this.options.oversightService;
  }

  public verifyLedger = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }

      const query = VerifyLedgerQuerySchema.parse(req.query);
      const result = await this.options.ledgerService.verify(
        req.auth.user.tenantId,
        query.fromSeq,
        query.toSeq,
      );

      if (this.options.eventBus && result.entriesChecked > 0) {
        const verifiedToSeq = query.toSeq ?? query.fromSeq + result.entriesChecked - 1;
        await this.options.eventBus.publish(
          createDomainEvent({
            type: DomainEventTypes.AUDIT_LEDGER_VERIFIED,
            tenantId: req.auth.user.tenantId,
            actorUserId: req.auth.user.id,
            correlationId: req.requestId,
            payload: {
              fromSeq: query.fromSeq,
              toSeq: verifiedToSeq,
              intact: result.intact,
              entriesChecked: result.entriesChecked,
              firstBrokenSeq: result.firstBrokenSeq,
            },
          }),
        );
      }

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public listLedgerEntries = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const query = LedgerEntriesQuerySchema.parse(req.query);
      const result = await this.options.ledgerService.listEntries(req.auth.user.tenantId, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public overrideFlag = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const oversight = this.getOversightService();
      const paramFlagId = typeof req.params.flagId === 'string' ? req.params.flagId : undefined;
      const body = paramFlagId
        ? {
            flagId: paramFlagId,
            ...FlagOverrideBodySchema.parse(req.body),
          }
        : OverrideFlagRequestSchema.parse(req.body);

      const validated = OverrideFlagRequestSchema.parse(body);
      const result = await oversight.overrideFlag(
        req.auth.user.tenantId,
        req.auth.user.id,
        validated,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };

  public listCases = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const oversight = this.getOversightService();
      const filters = ListCasesQuerySchema.parse(req.query);
      const cases = await oversight.listEscalationCases(req.auth.user.tenantId, filters);
      res.status(200).json({ cases });
    } catch (err) {
      next(err);
    }
  };

  public getCase = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const oversight = this.getOversightService();
      const caseId = requireParam(req, 'caseId');
      const escalationCase = await oversight.getEscalationCase(req.auth.user.tenantId, caseId);
      res.status(200).json({ escalationCase });
    } catch (err) {
      next(err);
    }
  };

  public submitVerdict = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required');
      }
      const oversight = this.getOversightService();
      const caseId = requireParam(req, 'caseId');
      const body = SubmitVerdictRequestSchema.parse(req.body);
      const result = await oversight.submitVerdict(
        req.auth.user.tenantId,
        req.auth.user.id,
        caseId,
        body,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  };
}
