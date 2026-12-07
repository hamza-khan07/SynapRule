import {
  ALLOWED_JSON_LOGIC_OPERATORS,
  CompileNaturalLanguageRuleResponseSchema,
  DomainEventTypes,
  Severity,
  SeveritySchema,
  createDomainEvent,
  evaluateRuleCondition,
  evaluateRulesBatch,
  getReferencedFields,
  validateJsonLogic,
  type ClauseDto,
  type CompileNaturalLanguageRuleRequest,
  type CompileNaturalLanguageRuleResponse,
  type CreateRuleRequest,
  type DomainEventBusPort,
  type EvaluatableRule,
  type JsonLogicRule,
  type RollbackRuleRequest,
  type RuleBatchEvaluationResult,
  type RuleDto,
  type RuleVersionDto,
} from '@synaprule/shared';
import { AppError, BadRequestError, NotFoundError } from '../../shared/errors/app-error.js';
import type { AIGovernanceFacade } from '../ai-governance/index.js';
import type { ListRulesFilter, RuleEngineRepository } from './repository.js';

export interface PolicyLookupPort {
  assertPackExists(tenantId: string, policyPackId: string): Promise<void>;
  listClausesByPack(
    tenantId: string,
    policyPackId: string,
    clauseIds?: readonly string[],
  ): Promise<ClauseDto[]>;
}

export interface CreateRuleVersionInput {
  name?: string;
  description?: string | null;
  taskType?: string;
  severity: Severity;
  nonOverridable: boolean;
  message: string;
  logic: JsonLogicRule;
  citedClauseIds: string[];
}

export interface RuleEngineServiceDeps {
  repository: RuleEngineRepository;
  policyLookup: PolicyLookupPort;
  aiGovernance: Pick<AIGovernanceFacade, 'runGovernedCompletion'>;
  eventBus: DomainEventBusPort;
}

function assertValidAndSafeJsonLogic(logic: JsonLogicRule): void {
  const validation = validateJsonLogic(logic);
  if (!validation.valid) {
    throw new BadRequestError(
      'Invalid JSON-Logic rule expression',
      { errors: validation.errors },
      'INVALID_JSON_LOGIC',
    );
  }

  try {
    // Dry-run against an empty object ensures the expression executes cleanly without runtime errors.
    evaluateRuleCondition(logic, {});
  } catch (err) {
    throw new BadRequestError(
      'JSON-Logic expression failed dry evaluation check',
      { error: err instanceof Error ? err.message : 'evaluation failed' },
      'INVALID_JSON_LOGIC',
    );
  }
}

function parseCompiledJsonOutput(rawContent: string): {
  logic: unknown;
  suggestedSeverity: Severity;
  explanation: string;
} {
  let trimmed = rawContent.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced && fenced[1]) {
    trimmed = fenced[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new AppError({
      statusCode: 422,
      code: 'INVALID_COMPILED_RULE',
      message: 'AI compiler returned non-JSON output that cannot be reviewed',
    });
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new AppError({
      statusCode: 422,
      code: 'INVALID_COMPILED_RULE',
      message: 'AI compiler output must be a JSON object containing logic and explanation',
    });
  }

  const obj = parsed as Record<string, unknown>;
  const severityParse = SeveritySchema.safeParse(obj.suggestedSeverity ?? obj.severity);
  const suggestedSeverity = severityParse.success ? severityParse.data : Severity.MEDIUM;

  const explanation =
    typeof obj.explanation === 'string' && obj.explanation.trim().length > 0
      ? obj.explanation.trim()
      : 'AI-compiled compliance condition requiring human review prior to activation.';

  return {
    logic: obj.logic,
    suggestedSeverity,
    explanation,
  };
}

function buildCompileMessages(
  input: CompileNaturalLanguageRuleRequest,
  clauses: readonly ClauseDto[],
): Array<{ role: 'system' | 'user'; content: string }> {
  const operatorsList = Array.from(ALLOWED_JSON_LOGIC_OPERATORS).join(', ');
  const clauseSnippet =
    clauses.length > 0
      ? clauses
          .slice(0, 10)
          .map((c) => {
            const label = [c.sectionNo, c.heading].filter(Boolean).join(' ').trim();
            return `- [${label || 'Clause'}] ${c.body.slice(0, 260)}`;
          })
          .join('\n')
      : 'No policy clauses indexed yet for this pack.';

  return [
    {
      role: 'system',
      content: [
        'You are a compliance policy-as-code compiler converting English, Urdu, or Roman-Urdu policy rules into portable JSON-Logic.',
        `Output ONLY valid JSON matching: {"logic": <JSON-Logic object>, "suggestedSeverity": "INFO|LOW|MEDIUM|HIGH|CRITICAL", "explanation": "<concise rationale>"}.`,
        `Allowed JSON-Logic operators ONLY: ${operatorsList}.`,
        'Important: The JSON-Logic expression must evaluate to TRUE when a compliance VIOLATION occurs.',
        'Never invent disallowed operators like "log" or prototype keys.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Task Type: ${input.taskType}`,
        `Language: ${input.language}`,
        `Natural Language Rule: ${input.naturalLanguageText}`,
        `Relevant Policy Clauses:\n${clauseSnippet}`,
      ].join('\n\n'),
    },
  ];
}

/**
 * Compliance Rule Studio & Execution Engine (`FR-3.5`, `FR-3.6`, `FR-3.7`, `UC-07`, `UC-08`).
 * - Stores immutable `RuleVersion` rows and enforces JSON-Logic validation via `@synaprule/shared`.
 * - Compiles English / Urdu / Roman-Urdu NL rules ONLY via `AIGovernanceFacade` and validates before human approval.
 * - Emits `RULE_CREATED`, `RULE_ACTIVATED`, and `RULE_ROLLED_BACK` ledger events.
 */
export class RuleEngineService {
  constructor(private readonly deps: RuleEngineServiceDeps) {}

  public async listRules(tenantId: string, filters?: ListRulesFilter): Promise<RuleDto[]> {
    return this.deps.repository.listRules(tenantId, filters);
  }

  public async getRule(tenantId: string, ruleId: string): Promise<RuleDto> {
    const rule = await this.deps.repository.getRuleById(tenantId, ruleId);
    if (!rule) {
      throw new NotFoundError('Compliance rule not found');
    }
    return rule;
  }

  public async listRuleVersions(tenantId: string, ruleId: string): Promise<RuleVersionDto[]> {
    return this.deps.repository.listRuleVersions(tenantId, ruleId);
  }

  public async createRule(
    tenantId: string,
    actorUserId: string,
    input: CreateRuleRequest,
  ): Promise<RuleDto> {
    assertValidAndSafeJsonLogic(input.logic);
    await this.assertCitedClausesInPack(tenantId, input.policyPackId, input.citedClauseIds);

    const rule = await this.deps.repository.createRule({
      tenantId,
      policyPackId: input.policyPackId,
      name: input.name,
      description: input.description ?? null,
      taskType: input.taskType,
      severity: input.severity,
      nonOverridable: input.nonOverridable,
      message: input.message,
      logic: input.logic,
      citedClauseIds: input.citedClauseIds,
      createdById: actorUserId,
    });

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.RULE_CREATED,
        tenantId,
        actorUserId,
        payload: {
          ruleId: rule.id,
          ruleVersionId: rule.latestVersion.id,
          policyPackId: rule.policyPackId,
          versionNumber: rule.latestVersion.versionNumber,
          taskType: rule.taskType,
        },
      }),
    );

    return rule;
  }

  public async createRuleVersion(
    tenantId: string,
    ruleId: string,
    actorUserId: string,
    input: CreateRuleVersionInput,
  ): Promise<RuleDto> {
    assertValidAndSafeJsonLogic(input.logic);

    const existing = await this.deps.repository.getRuleById(tenantId, ruleId);
    if (!existing) {
      throw new NotFoundError('Compliance rule not found');
    }

    await this.assertCitedClausesInPack(tenantId, existing.policyPackId, input.citedClauseIds);

    const updated = await this.deps.repository.createRuleVersion({
      tenantId,
      ruleId,
      name: input.name,
      description: input.description,
      taskType: input.taskType,
      severity: input.severity,
      nonOverridable: input.nonOverridable,
      message: input.message,
      logic: input.logic,
      citedClauseIds: input.citedClauseIds,
      createdById: actorUserId,
    });

    if (!updated) {
      throw new NotFoundError('Compliance rule not found');
    }

    return updated;
  }

  /**
   * Compiles an English, Urdu, or Roman-Urdu rule description into JSON-Logic
   * strictly through `AIGovernanceFacade` and validates against the shared schema
   * BEFORE presenting to a human reviewer (never auto-saves or auto-activates; `FR-3.6`, `SF-01`).
   */
  public async compileNaturalLanguageRule(
    tenantId: string,
    actorUserId: string,
    input: CompileNaturalLanguageRuleRequest,
  ): Promise<CompileNaturalLanguageRuleResponse> {
    await this.deps.policyLookup.assertPackExists(tenantId, input.policyPackId);
    const clauses = await this.deps.policyLookup.listClausesByPack(tenantId, input.policyPackId);

    const completion = await this.deps.aiGovernance.runGovernedCompletion({
      tenantId,
      actorUserId,
      messages: buildCompileMessages(input, clauses),
      jsonMode: true,
      temperature: 0.1,
      citedClauses: clauses.slice(0, 5).map((clause) => ({ clauseId: clause.id, score: 0.85 })),
    });

    const parsed = parseCompiledJsonOutput(completion.content);
    const jsonLogicCheck = validateJsonLogic(parsed.logic);
    if (!jsonLogicCheck.valid) {
      throw new AppError({
        statusCode: 422,
        code: 'INVALID_COMPILED_RULE',
        message: 'AI-compiled rule failed JSON-Logic validation prior to human approval',
        details: { errors: jsonLogicCheck.errors },
      });
    }

    const validatedLogic = parsed.logic as JsonLogicRule;
    try {
      evaluateRuleCondition(validatedLogic, {});
    } catch (err) {
      throw new AppError({
        statusCode: 422,
        code: 'INVALID_COMPILED_RULE',
        message: 'AI-compiled rule failed runtime dry-evaluation check',
        details: { error: err instanceof Error ? err.message : 'evaluation error' },
      });
    }

    const response: CompileNaturalLanguageRuleResponse = {
      logic: validatedLogic,
      referencedFields: getReferencedFields(validatedLogic),
      suggestedSeverity: parsed.suggestedSeverity,
      explanation: parsed.explanation,
      valid: true,
    };

    const schemaCheck = CompileNaturalLanguageRuleResponseSchema.safeParse(response);
    if (!schemaCheck.success) {
      throw new AppError({
        statusCode: 422,
        code: 'INVALID_COMPILED_RULE',
        message: 'AI-compiled rule output failed response schema validation',
        details: { issues: schemaCheck.error.issues },
      });
    }

    return schemaCheck.data;
  }

  public async activateRuleVersion(
    tenantId: string,
    ruleId: string,
    versionId: string,
    actorUserId: string,
  ): Promise<RuleDto> {
    const result = await this.deps.repository.activateRuleVersion(tenantId, ruleId, versionId);
    if (!result) {
      throw new NotFoundError('Compliance rule not found');
    }

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.RULE_ACTIVATED,
        tenantId,
        actorUserId,
        payload: {
          ruleId: result.rule.id,
          ruleVersionId: result.activatedVersion.id,
          versionNumber: result.activatedVersion.versionNumber,
          supersededVersionId: result.supersededVersionId,
        },
      }),
    );

    return result.rule;
  }

  public async rollbackRule(
    tenantId: string,
    ruleId: string,
    actorUserId: string,
    input: RollbackRuleRequest,
  ): Promise<RuleDto> {
    const result = await this.deps.repository.rollbackRuleVersion(
      tenantId,
      ruleId,
      input.targetVersionId,
    );
    if (!result) {
      throw new NotFoundError('Compliance rule not found');
    }

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.RULE_ROLLED_BACK,
        tenantId,
        actorUserId,
        payload: {
          ruleId: result.rule.id,
          fromVersionId: result.fromVersionId,
          toVersionId: result.toVersion.id,
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
        },
      }),
    );

    return result.rule;
  }

  public async deleteRule(tenantId: string, ruleId: string): Promise<void> {
    const deleted = await this.deps.repository.deleteRule(tenantId, ruleId);
    if (!deleted) {
      throw new NotFoundError('Compliance rule not found');
    }
  }

  /**
   * Public read/execution interface for `coaching` (`docs/ARCHITECTURE.md` §1).
   */
  public async getActiveEvaluatableRules(
    tenantId: string,
    taskType?: string,
  ): Promise<EvaluatableRule[]> {
    return this.deps.repository.listActiveEvaluatableRules(tenantId, taskType);
  }

  public async evaluateTaskSubmission(
    tenantId: string,
    taskType: string,
    fields: Record<string, unknown>,
  ): Promise<RuleBatchEvaluationResult> {
    const rules = await this.deps.repository.listActiveEvaluatableRules(tenantId, taskType);
    return evaluateRulesBatch(rules, fields);
  }

  private async assertCitedClausesInPack(
    tenantId: string,
    policyPackId: string,
    citedClauseIds: readonly string[],
  ): Promise<void> {
    await this.deps.policyLookup.assertPackExists(tenantId, policyPackId);
    const uniqueIds = Array.from(new Set(citedClauseIds));
    const found = await this.deps.policyLookup.listClausesByPack(tenantId, policyPackId, uniqueIds);
    const foundIds = new Set(found.map((c) => c.id));
    const missing = uniqueIds.filter((id) => !foundIds.has(id));
    if (missing.length > 0) {
      throw new BadRequestError(
        'One or more cited policy clauses were not found in the specified Policy Pack',
        { missingClauseIds: missing },
        'INVALID_CITED_CLAUSES',
      );
    }
  }
}
