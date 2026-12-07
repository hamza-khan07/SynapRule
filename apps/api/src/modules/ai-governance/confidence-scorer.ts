import type { RuleAgreementStatus } from './deterministic-validator.js';

export interface SampledAnswerSignature {
  flags: readonly string[];
  citedClauseIds: readonly string[];
}

export interface GroundingMetrics {
  entailedStatements: number;
  totalStatements: number;
  anyStatementRemoved?: boolean;
}

export interface ConfidenceScoreInput {
  /** Re-ranker scores [0..1] for cited policy clauses; Algorithm 2 uses top 3 mean (`sRet`). */
  citedClauseScores: readonly number[];
  /** Deterministic rule agreement state (`AGREES` -> 1, `NO_RULES_APPLIED` -> 0.5, `CONFLICT` -> 0). */
  ruleAgreement: RuleAgreementStatus;
  /** Up to N=3 sampled outputs to measure self-consistency agreement ratio (`sCons`). */
  sampledAnswers?: readonly SampledAnswerSignature[];
  /** Direct self-consistency override [0..1] when sampledAnswers is not provided. */
  selfConsistencyRatio?: number;
  /** Grounding NLI ratio metrics (`sGnd` + `anyStatementRemoved` 0.8x penalty). */
  grounding?: GroundingMetrics;
  /** Direct grounding ratio [0..1] when GroundingMetrics is omitted. */
  groundingRatio?: number;
  /** Triggers `conf <- conf * 0.8` per Algorithm 2 line 6 when true. */
  anyStatementRemoved?: boolean;
  /** Tenant `confidenceThreshold` (default 0.7). Score strictly below triggers abstention. */
  confidenceThreshold: number;
}

export interface ConfidenceScoreResult {
  score: number;
  abstained: boolean;
  threshold: number;
  components: {
    sRet: number;
    sRule: number;
    sCons: number;
    sGnd: number;
    penaltyApplied: boolean;
    rawConfidence: number;
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function computeTop3Mean(scores: readonly number[]): number {
  if (scores.length === 0) {
    return 0;
  }
  const top3 = [...scores]
    .map(clamp01)
    .sort((a, b) => b - a)
    .slice(0, 3);
  const sum = top3.reduce((acc, s) => acc + s, 0);
  return sum / top3.length;
}

function computeRuleScore(ruleAgreement: RuleAgreementStatus): number {
  switch (ruleAgreement) {
    case 'AGREES':
      return 1;
    case 'NO_RULES_APPLIED':
      return 0.5;
    case 'CONFLICT':
      return 0;
  }
}

function computeConsistencyScore(input: ConfidenceScoreInput): number {
  if (input.sampledAnswers && input.sampledAnswers.length > 0) {
    const counts = new Map<string, number>();
    for (const sample of input.sampledAnswers) {
      const normalizedFlags = [...new Set(sample.flags)].sort().join(',');
      const normalizedClauses = [...new Set(sample.citedClauseIds)].sort().join(',');
      const signature = `${normalizedFlags}::${normalizedClauses}`;
      counts.set(signature, (counts.get(signature) ?? 0) + 1);
    }
    let maxAgreement = 0;
    for (const count of counts.values()) {
      if (count > maxAgreement) {
        maxAgreement = count;
      }
    }
    return clamp01(maxAgreement / input.sampledAnswers.length);
  }
  if (input.selfConsistencyRatio !== undefined) {
    return clamp01(input.selfConsistencyRatio);
  }
  return 1;
}

function computeGroundingScore(input: ConfidenceScoreInput): number {
  if (input.grounding) {
    if (input.grounding.totalStatements <= 0) {
      return 0;
    }
    return clamp01(input.grounding.entailedStatements / input.grounding.totalStatements);
  }
  if (input.groundingRatio !== undefined) {
    return clamp01(input.groundingRatio);
  }
  return 0;
}

/**
 * Confidence scoring & abstention gate per SRDS Algorithm 2 (`FR-4.6`, `FR-4.7`):
 * - `conf <- 0.30*sRet + 0.25*sRule + 0.20*sCons + 0.25*sGnd`
 * - `IF any statement was removed by grounding verifier THEN conf <- conf * 0.8`
 * - `RETURN round(conf, 2)`
 * - Abstain (`abstained = true`) when `score < tenant.confidenceThreshold`.
 */
export class ConfidenceScorer {
  public score(input: ConfidenceScoreInput): ConfidenceScoreResult {
    const sRet = computeTop3Mean(input.citedClauseScores);
    const sRule = computeRuleScore(input.ruleAgreement);
    const sCons = computeConsistencyScore(input);
    const sGnd = computeGroundingScore(input);

    const penaltyApplied = Boolean(
      input.anyStatementRemoved || input.grounding?.anyStatementRemoved,
    );

    const baseConfidence = 0.3 * sRet + 0.25 * sRule + 0.2 * sCons + 0.25 * sGnd;
    const adjusted = penaltyApplied ? baseConfidence * 0.8 : baseConfidence;
    const rounded = Math.round(clamp01(adjusted) * 100) / 100;
    const threshold = clamp01(input.confidenceThreshold);

    return {
      score: rounded,
      abstained: rounded < threshold,
      threshold,
      components: {
        sRet,
        sRule,
        sCons,
        sGnd,
        penaltyApplied,
        rawConfidence: baseConfidence,
      },
    };
  }
}
