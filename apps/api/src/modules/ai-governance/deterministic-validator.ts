import { CheckStatus, Severity } from '@synaprule/shared';

export type RuleAgreementStatus = 'AGREES' | 'NO_RULES_APPLIED' | 'CONFLICT';

export interface EvaluatedRuleSignal {
  ruleId: string;
  ruleName?: string;
  fieldName: string | null;
  severity: Severity;
  violated: boolean;
  reason: string;
  nonOverridable?: boolean;
  clauseIds?: string[];
}

export type DeterministicConstraint =
  | {
      type: 'required_field';
      id: string;
      fieldName: string;
      severity: Severity;
      reason?: string;
      clauseIds?: string[];
      nonOverridable?: boolean;
    }
  | {
      type: 'regex';
      id: string;
      fieldName: string;
      pattern: string;
      flags?: string;
      mustMatch: boolean;
      severity: Severity;
      reason?: string;
      clauseIds?: string[];
      nonOverridable?: boolean;
    }
  | {
      type: 'numeric_threshold';
      id: string;
      fieldName: string;
      min?: number;
      max?: number;
      severity: Severity;
      reason?: string;
      clauseIds?: string[];
      nonOverridable?: boolean;
    };

export interface AiDraftFlag {
  ruleId?: string | null;
  fieldName?: string | null;
  severity: Severity;
  reason: string;
  citedClauseIds?: string[];
}

export interface AiDraftSuggestion {
  summary: string;
  compliantClaim?: boolean;
  suggestions?: string[];
  flags?: AiDraftFlag[];
  citedClauseIds?: string[];
}

export interface ReconciledFlag {
  source: 'RULE' | 'AI';
  ruleId: string | null;
  fieldName: string | null;
  severity: Severity;
  reason: string;
  nonOverridable: boolean;
  citedClauseIds: string[];
}

export interface ValidationConflict {
  kind:
    | 'AI_CLAIMED_COMPLIANT_ON_RULE_VIOLATION'
    | 'AI_CONTRADICTED_PASSING_RULE'
    | 'AI_SEVERITY_MISMATCH'
    | 'UNGROUNDED_CITATION_REMOVED';
  detail: string;
  ruleId?: string;
  fieldName?: string | null;
}

export interface ReconcileInput {
  draft: AiDraftSuggestion;
  ruleSignals?: readonly EvaluatedRuleSignal[];
  constraints?: readonly DeterministicConstraint[];
  submissionFields?: Readonly<Record<string, unknown>>;
  validClauseIds?: ReadonlySet<string> | readonly string[];
}

export interface ReconcileResult {
  summary: string;
  suggestions: string[];
  flags: ReconciledFlag[];
  citedClauseIds: string[];
  effectiveStatus: Extract<CheckStatus, 'COMPLIANT' | 'FLAGGED'>;
  ruleAgreement: RuleAgreementStatus;
  overrodeAiSuggestion: boolean;
  anyStatementRemoved: boolean;
  removedStatementCount: number;
  conflicts: ValidationConflict[];
}

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  [Severity.INFO]: 0,
  [Severity.LOW]: 1,
  [Severity.MEDIUM]: 2,
  [Severity.HIGH]: 3,
  [Severity.CRITICAL]: 4,
};

function readFieldValue(
  fields: Readonly<Record<string, unknown>> | undefined,
  fieldPath: string,
): unknown {
  if (!fields) {
    return undefined;
  }
  if (fieldPath in fields) {
    return fields[fieldPath];
  }
  const parts = fieldPath.split('.');
  let current: unknown = fields;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null || !(part in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function evaluateConstraint(
  constraint: DeterministicConstraint,
  fields: Readonly<Record<string, unknown>> | undefined,
): EvaluatedRuleSignal {
  const value = readFieldValue(fields, constraint.fieldName);

  if (constraint.type === 'required_field') {
    const missing =
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim().length === 0) ||
      (Array.isArray(value) && value.length === 0);

    return {
      ruleId: constraint.id,
      fieldName: constraint.fieldName,
      severity: constraint.severity,
      violated: missing,
      reason:
        constraint.reason ??
        `Required field "${constraint.fieldName}" must be provided before submission.`,
      nonOverridable: constraint.nonOverridable ?? false,
      clauseIds: constraint.clauseIds ?? [],
    };
  }

  if (constraint.type === 'regex') {
    const str =
      typeof value === 'string'
        ? value
        : value === undefined || value === null
          ? ''
          : String(value);
    const regex = new RegExp(constraint.pattern, constraint.flags);
    const matched = regex.test(str);
    const violated = constraint.mustMatch ? !matched : matched;

    return {
      ruleId: constraint.id,
      fieldName: constraint.fieldName,
      severity: constraint.severity,
      violated,
      reason:
        constraint.reason ??
        `Field "${constraint.fieldName}" failed deterministic pattern validation (${constraint.pattern}).`,
      nonOverridable: constraint.nonOverridable ?? false,
      clauseIds: constraint.clauseIds ?? [],
    };
  }

  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  const minViolation = constraint.min !== undefined && (Number.isNaN(num) || num < constraint.min);
  const maxViolation = constraint.max !== undefined && (Number.isNaN(num) || num > constraint.max);
  const violated = minViolation || maxViolation;

  return {
    ruleId: constraint.id,
    fieldName: constraint.fieldName,
    severity: constraint.severity,
    violated,
    reason:
      constraint.reason ?? `Field "${constraint.fieldName}" violated numeric threshold bounds.`,
    nonOverridable: constraint.nonOverridable ?? false,
    clauseIds: constraint.clauseIds ?? [],
  };
}

function filterValidClauses(
  clauseIds: readonly string[] | undefined,
  validSet: ReadonlySet<string> | null,
): { kept: string[]; removedCount: number } {
  const input = clauseIds ?? [];
  if (!validSet) {
    return { kept: Array.from(new Set(input)), removedCount: 0 };
  }
  const kept: string[] = [];
  let removedCount = 0;
  for (const id of input) {
    if (validSet.has(id)) {
      if (!kept.includes(id)) {
        kept.push(id);
      }
    } else {
      removedCount += 1;
    }
  }
  return { kept, removedCount };
}

/**
 * Cross-checks AI suggestions & flags against deterministic rules (`FR-4.5`, SRDS Algorithm 1 lines 14-15).
 * Rules ALWAYS win: violated rules cannot be ignored, downgraded, or overridden by AI output.
 */
export class DeterministicValidator {
  public reconcile(input: ReconcileInput): ReconcileResult {
    const validClauseSet =
      input.validClauseIds === undefined
        ? null
        : input.validClauseIds instanceof Set
          ? input.validClauseIds
          : new Set(input.validClauseIds);

    const constraintSignals = (input.constraints ?? []).map((constraint) =>
      evaluateConstraint(constraint, input.submissionFields),
    );
    const allRuleSignals = [...(input.ruleSignals ?? []), ...constraintSignals];
    const rulesApplied = allRuleSignals.length > 0;

    const violatedRules = allRuleSignals.filter((r) => r.violated);
    const passingRules = allRuleSignals.filter((r) => !r.violated);

    const passingRuleIds = new Set(passingRules.map((r) => r.ruleId));
    const passingFields = new Set(
      passingRules.map((r) => r.fieldName).filter((f): f is string => Boolean(f)),
    );
    const violatedRuleIds = new Set(violatedRules.map((r) => r.ruleId));
    const violatedFields = new Set(
      violatedRules.map((r) => r.fieldName).filter((f): f is string => Boolean(f)),
    );

    const conflicts: ValidationConflict[] = [];
    let removedStatementCount = 0;
    let overrodeAiSuggestion = false;
    let agreesWithAllRules = true;

    // 1. Always emit authoritative deterministic rule violations first
    const reconciledFlags: ReconciledFlag[] = violatedRules.map((rule) => ({
      source: 'RULE',
      ruleId: rule.ruleId,
      fieldName: rule.fieldName,
      severity: rule.severity,
      reason: rule.reason,
      nonOverridable: rule.nonOverridable ?? false,
      citedClauseIds: Array.from(new Set(rule.clauseIds ?? [])),
    }));

    // Check if AI falsely claimed compliance despite rule violations
    if (violatedRules.length > 0 && input.draft.compliantClaim === true) {
      agreesWithAllRules = false;
      overrodeAiSuggestion = true;
      conflicts.push({
        kind: 'AI_CLAIMED_COMPLIANT_ON_RULE_VIOLATION',
        detail: `AI draft claimed compliant while ${violatedRules.length} deterministic rule(s) failed.`,
      });
    }

    // Check if AI missed any deterministic rule violation
    const draftFlags = input.draft.flags ?? [];
    for (const rule of violatedRules) {
      const covered = draftFlags.some(
        (df) =>
          (df.ruleId && df.ruleId === rule.ruleId) ||
          (rule.fieldName && df.fieldName === rule.fieldName),
      );
      if (!covered) {
        overrodeAiSuggestion = true;
      }
    }

    // 2. Filter and reconcile AI draft flags against passing/violated rules and known clauses
    for (const aiFlag of draftFlags) {
      const originalCitations = aiFlag.citedClauseIds ?? [];
      const citationCheck = filterValidClauses(originalCitations, validClauseSet);
      removedStatementCount += citationCheck.removedCount;
      if (citationCheck.removedCount > 0) {
        conflicts.push({
          kind: 'UNGROUNDED_CITATION_REMOVED',
          detail: `Removed ${citationCheck.removedCount} ungrounded clause citation(s) from AI flag.`,
          fieldName: aiFlag.fieldName ?? null,
        });
      }

      // If AI flag explicitly relied on citations and none exist in the retrieved context, drop it
      if (validClauseSet && originalCitations.length > 0 && citationCheck.kept.length === 0) {
        removedStatementCount += 1;
        conflicts.push({
          kind: 'UNGROUNDED_CITATION_REMOVED',
          detail: `Dropped ungrounded AI flag "${aiFlag.reason}" with no valid cited clause.`,
          fieldName: aiFlag.fieldName ?? null,
        });
        continue;
      }

      // If AI flag targets a deterministic rule or field that actually PASSED, rule wins (drop AI flag)
      const hitsPassingRule =
        (aiFlag.ruleId && passingRuleIds.has(aiFlag.ruleId)) ||
        (aiFlag.fieldName &&
          passingFields.has(aiFlag.fieldName) &&
          !violatedFields.has(aiFlag.fieldName));

      if (hitsPassingRule) {
        agreesWithAllRules = false;
        overrodeAiSuggestion = true;
        conflicts.push({
          kind: 'AI_CONTRADICTED_PASSING_RULE',
          detail: `Dropped AI flag on ${aiFlag.fieldName ?? aiFlag.ruleId} because deterministic rule passed.`,
          ...(aiFlag.ruleId ? { ruleId: aiFlag.ruleId } : {}),
          fieldName: aiFlag.fieldName ?? null,
        });
        continue;
      }

      // If AI flag refers to an already-emitted rule violation, do not duplicate; check severity downgrade
      const matchedRule = violatedRules.find(
        (r) =>
          (aiFlag.ruleId && r.ruleId === aiFlag.ruleId) ||
          (r.fieldName && aiFlag.fieldName === r.fieldName),
      );
      if (matchedRule) {
        if (SEVERITY_RANK[aiFlag.severity] < SEVERITY_RANK[matchedRule.severity]) {
          overrodeAiSuggestion = true;
          conflicts.push({
            kind: 'AI_SEVERITY_MISMATCH',
            detail: `AI suggested ${aiFlag.severity} on ${matchedRule.ruleId}, deterministic rule enforces ${matchedRule.severity}.`,
            ruleId: matchedRule.ruleId,
            fieldName: matchedRule.fieldName,
          });
        }
        continue;
      }

      if (aiFlag.ruleId && violatedRuleIds.has(aiFlag.ruleId)) {
        continue;
      }

      reconciledFlags.push({
        source: 'AI',
        ruleId: aiFlag.ruleId ?? null,
        fieldName: aiFlag.fieldName ?? null,
        severity: aiFlag.severity,
        reason: aiFlag.reason,
        nonOverridable: false,
        citedClauseIds: citationCheck.kept,
      });
    }

    // 3. Reconcile top-level cited clauses
    const topCitationsCheck = filterValidClauses(input.draft.citedClauseIds, validClauseSet);
    removedStatementCount += topCitationsCheck.removedCount;
    if (topCitationsCheck.removedCount > 0) {
      conflicts.push({
        kind: 'UNGROUNDED_CITATION_REMOVED',
        detail: `Removed ${topCitationsCheck.removedCount} ungrounded top-level clause citation(s).`,
      });
    }

    const mergedCitedClauseIds = Array.from(
      new Set([...topCitationsCheck.kept, ...reconciledFlags.flatMap((f) => f.citedClauseIds)]),
    );

    const ruleSuggestions = violatedRules.map((r) => `[Rule ${r.ruleId}] ${r.reason}`);
    const suggestions = Array.from(
      new Set([...ruleSuggestions, ...(input.draft.suggestions ?? [])]),
    );

    const summary =
      violatedRules.length > 0 && input.draft.compliantClaim === true
        ? `Policy violations detected by deterministic rules: ${violatedRules.map((r) => r.reason).join(' ')}`
        : input.draft.summary;

    const ruleAgreement: RuleAgreementStatus = !rulesApplied
      ? 'NO_RULES_APPLIED'
      : agreesWithAllRules
        ? 'AGREES'
        : 'CONFLICT';

    return {
      summary,
      suggestions,
      flags: reconciledFlags,
      citedClauseIds: mergedCitedClauseIds,
      effectiveStatus: reconciledFlags.length > 0 ? CheckStatus.FLAGGED : CheckStatus.COMPLIANT,
      ruleAgreement,
      overrodeAiSuggestion,
      anyStatementRemoved: removedStatementCount > 0,
      removedStatementCount,
      conflicts,
    };
  }
}
