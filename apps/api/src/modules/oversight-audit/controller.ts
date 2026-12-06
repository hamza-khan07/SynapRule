import type { NextFunction, Request, Response } from 'express';
import {
  DomainEventTypes,
  VerifyLedgerQuerySchema,
  createDomainEvent,
  type DomainEventBusPort,
} from '@synaprule/shared';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { LedgerService } from './ledger.service.js';

export interface OversightAuditControllerOptions {
  ledgerService: LedgerService;
  eventBus?: DomainEventBusPort;
}

/**
 * HTTP controller for `/api/v1/audit/*` (`FR-7.2`, `UC-18`).
 */
export class OversightAuditController {
  constructor(private readonly options: OversightAuditControllerOptions) {}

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
}
