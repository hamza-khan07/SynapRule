import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  CompileNaturalLanguageRuleRequestSchema,
  CreateRuleRequestSchema,
  JsonLogicExpressionSchema,
  RollbackRuleRequestSchema,
  RuleStatusSchema,
  SeveritySchema,
  UuidSchema,
} from '@synaprule/shared';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { RuleEngineService } from './service.js';

export const ListRulesQuerySchema = z.object({
  policyPackId: UuidSchema.optional(),
  taskType: z.string().trim().min(1).max(80).optional(),
  status: RuleStatusSchema.optional(),
});

export const CreateRuleVersionRequestSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  taskType: z.string().trim().min(1).max(80).optional(),
  severity: SeveritySchema,
  nonOverridable: z.boolean().default(false),
  message: z.string().trim().min(3).max(500),
  logic: JsonLogicExpressionSchema,
  citedClauseIds: z.array(UuidSchema).min(1, 'At least one policy clause must be linked'),
});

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
 * HTTP controllers for `/api/v1/rules/*` (`FR-3.5`, `FR-3.6`, `FR-3.7`, `UC-07`, `UC-08`).
 */
export class RuleEngineController {
  constructor(private readonly service: RuleEngineService) {}

  public listRules = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const filters = ListRulesQuerySchema.parse(req.query);
      const rules = await this.service.listRules(user.tenantId, filters);
      res.status(200).json({ rules });
    } catch (err) {
      next(err);
    }
  };

  public getRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      const rule = await this.service.getRule(user.tenantId, ruleId);
      res.status(200).json({ rule });
    } catch (err) {
      next(err);
    }
  };

  public listVersions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      const versions = await this.service.listRuleVersions(user.tenantId, ruleId);
      res.status(200).json({ versions });
    } catch (err) {
      next(err);
    }
  };

  public createRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const body = CreateRuleRequestSchema.parse(req.body);
      const rule = await this.service.createRule(user.tenantId, user.id, body);
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  };

  public createRuleVersion = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      const body = CreateRuleVersionRequestSchema.parse(req.body);
      const rule = await this.service.createRuleVersion(user.tenantId, ruleId, user.id, body);
      res.status(201).json({ rule });
    } catch (err) {
      next(err);
    }
  };

  public compileNaturalLanguageRule = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const body = CompileNaturalLanguageRuleRequestSchema.parse(req.body);
      const compiled = await this.service.compileNaturalLanguageRule(user.tenantId, user.id, body);
      res.status(200).json(compiled);
    } catch (err) {
      next(err);
    }
  };

  public activateVersion = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      const versionId = requireParam(req, 'versionId');
      const rule = await this.service.activateRuleVersion(
        user.tenantId,
        ruleId,
        versionId,
        user.id,
      );
      res.status(200).json({ rule });
    } catch (err) {
      next(err);
    }
  };

  public rollbackRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      const body = RollbackRuleRequestSchema.parse(req.body);
      const rule = await this.service.rollbackRule(user.tenantId, ruleId, user.id, body);
      res.status(200).json({ rule });
    } catch (err) {
      next(err);
    }
  };

  public deleteRule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = requireAuthUser(req);
      const ruleId = requireParam(req, 'ruleId');
      await this.service.deleteRule(user.tenantId, ruleId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  };
}
