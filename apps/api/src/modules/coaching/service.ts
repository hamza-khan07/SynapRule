import {
  CheckStatus,
  DomainEventTypes,
  FlagStatus,
  Language,
  ModelTier,
  Severity,
  SubmissionStatus,
  createDomainEvent,
  type AskPolicyRequest,
  type AskPolicyResponse,
  type CitationDto,
  type CoachingCheckResponse,
  type CoachingCheckSummaryDto,
  type DomainEventBusPort,
  type EscalationCaseDetailDto,
  type EvaluatableRule,
  type RuleBatchEvaluationResult,
  type SubmitCoachingCheckRequest,
} from '@synaprule/shared';
import { NotFoundError } from '../../shared/errors/app-error.js';
import type {
  AIGovernanceFacade,
  EvaluatedRuleSignal,
  RetrievedClause,
} from '../ai-governance/index.js';
import type { ClauseDocumentInfo, HybridClauseCandidate } from '../policy-management/index.js';
import type {
  CoachingRepository,
  FlagOverrideOutcomeInput,
  OversightFlagRecord,
  SaveCitationInput,
  SaveFlagInput,
  VerdictOutcomeInput,
} from './repository.js';

export type AbstentionEscalationHandler = (input: {
  tenantId: string;
  submissionId: string;
  flagId: string;
  severity: Severity;
  actorUserId: string;
}) => Promise<unknown>;

/**
 * Flag and submission access that `oversight-audit` needs without touching coaching tables.
 */
export interface CoachingOversightPort {
  getFlagForOversight(tenantId: string, flagId: string): Promise<OversightFlagRecord | null>;
  getFlagDetailsForOversight(
    tenantId: string,
    flagIds: string[],
  ): Promise<Map<string, EscalationCaseDetailDto>>;
  updateFlagOverrideOutcome(tenantId: string, input: FlagOverrideOutcomeInput): Promise<void>;
  applyVerdictOutcome(tenantId: string, input: VerdictOutcomeInput): Promise<void>;
}

export interface PolicyRetrievalPort {
  getClausesWithDocumentsByIds(
    tenantId: string,
    clauseIds: readonly string[],
  ): Promise<ClauseDocumentInfo[]>;
  searchHybridClauseCandidates(
    tenantId: string,
    queryText: string,
    queryEmbedding: readonly number[],
    policyPackId?: string,
    limit?: number,
  ): Promise<HybridClauseCandidate[]>;
}

export interface RuleEvaluationPort {
  getActiveEvaluatableRules(tenantId: string, taskType?: string): Promise<EvaluatableRule[]>;
  evaluateTaskSubmission(
    tenantId: string,
    taskType: string,
    fields: Record<string, unknown>,
  ): Promise<RuleBatchEvaluationResult>;
}

export interface CoachingServiceDeps {
  repository: CoachingRepository;
  ruleEngine: RuleEvaluationPort;
  policyRetrieval: PolicyRetrievalPort;
  aiGovernance: Pick<
    AIGovernanceFacade,
    'maskObject' | 'maskText' | 'embedTexts' | 'retrieveClauses' | 'runGovernedCompletion'
  >;
  eventBus: DomainEventBusPort;
  onAbstentionEscalation?: AbstentionEscalationHandler;
}

function getDeterministicPassMessage(language: Language): string {
  switch (language) {
    case Language.UR:
      return 'تمام لاگو قواعد و ضوابط کی تعمیل کی جانچ کامیاب رہی۔';
    case Language.ROMAN_URDU:
      return 'Tamam laagu deterministic compliance checks pass ho gaye hain.';
    case Language.EN:
    default:
      return 'All applicable deterministic compliance checks passed.';
  }
}

function getAbstentionReviewReason(language: Language): string {
  switch (language) {
    case Language.UR:
      return 'کم اعتماد کی وجہ سے اے آئی نے حتمی رائے روک دی ہے؛ اس کام کے لیے انسانی تعمیلی جائزہ درکار ہے۔';
    case Language.ROMAN_URDU:
      return 'Kam aitmaad ki wajah se AI ne faisla rok diya hai aur is ke liye insani compliance review zaroori hai.';
    case Language.EN:
    default:
      return 'Low-confidence coaching check abstained below tenant threshold and requires human compliance review.';
  }
}

const NARRATIVE_FIELD_KEYS = new Set([
  'notes',
  'note',
  'narrative',
  'description',
  'summary',
  'explanation',
  'comment',
  'comments',
  'details',
  'remarks',
  'justification',
  'query',
  'text',
]);

export function getAdvisoryNotice(language: Language): string {
  switch (language) {
    case Language.UR:
      return 'انتباہ: یہ رہنمائی صرف مشاورتی ہے۔ حتمی تعمیلی فیصلہ ہمیشہ مجاز انسانی ریویور کرتا ہے۔';
    case Language.ROMAN_URDU:
      return 'Advisory notice: Yeh rahnumai sirf mashwarati hai. Aakhri compliance faisla hamesha human reviewer karta hai.';
    case Language.EN:
    default:
      return 'Advisory only: AI guidance supports staff compliance; a human reviewer always holds final authority.';
  }
}

function getOutOfScopeDeclineMessage(language: Language): {
  answer: string;
  followUpSuggestions: string[];
} {
  switch (language) {
    case Language.UR:
      return {
        answer:
          'معذرت، آپ کا سوال آپ کے ادارے کے موجودہ پالیسی پیک کے دائرہ کار سے باہر معلوم ہوتا ہے یا اس سے متعلق کوئی پالیسی شق نہیں ملی۔ براہ کرم اپنے کمپلائنس آفیسر سے رجوع کریں۔',
        followUpSuggestions: [
          'اپنے فعال پالیسی پیک کی موضوعات سے متعلق سوال پوچھیں۔',
          'کسی مخصوص دفعہ یا عمل کا حوالہ شامل کر کے دوبارہ کوشش کریں۔',
        ],
      };
    case Language.ROMAN_URDU:
      return {
        answer:
          'Maazrat, aap ka sawal aap ke organization ke mojooda Policy Pack ke scope se bahar hai ya is par koi policy clause nahi mili. Barah-e-karam apne Compliance Officer se rabta karein.',
        followUpSuggestions: [
          'Apne active Policy Pack ke mutalliq sawal poochein.',
          'Specific policy section ya workflow ka zikr kar ke dobara poochein.',
        ],
      };
    case Language.EN:
    default:
      return {
        answer:
          "I'm sorry, I must politely decline this question because it appears outside the scope of your organization's active Policy Pack. Please rephrase with policy terms or contact your Compliance Officer.",
        followUpSuggestions: [
          'Ask a question directly tied to an uploaded policy document or procedure.',
          'Specify the policy domain (e.g., KYC, cash thresholds, or conflict of interest).',
        ],
      };
  }
}

function getLanguageInstruction(language: Language): string {
  switch (language) {
    case Language.UR:
      return 'Respond strictly in formal Urdu script (اردو) for summary, reasons, answer, and suggestions.';
    case Language.ROMAN_URDU:
      return 'Respond clearly in Roman Urdu for summary, reasons, answer, and suggestions.';
    case Language.EN:
    default:
      return 'Respond clearly in English.';
  }
}

function hasNarrativeTextFields(fields: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value !== 'string') continue;
    const lowerKey = key.toLowerCase();
    if (NARRATIVE_FIELD_KEYS.has(lowerKey) && value.trim().length >= 12) {
      return true;
    }
  }
  return false;
}

function buildSearchQueryFromMaskedSubmission(
  taskType: string,
  maskedFields: Record<string, unknown>,
): string {
  const parts: string[] = [taskType.replace(/[_-]+/g, ' ')];
  for (const [key, value] of Object.entries(maskedFields)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && value.trim().length > 0) {
      parts.push(`${key} ${value.trim()}`);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      parts.push(`${key} ${String(value)}`);
    }
  }
  return parts.join(' ').slice(0, 600);
}

function buildExcerpt(body: string, maxLen = 220): string {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

function hydrateCitations(
  clauseIds: readonly string[],
  clauseDocMap: ReadonlyMap<string, ClauseDocumentInfo>,
  retrievedMap: ReadonlyMap<string, RetrievedClause>,
  defaultScore: number,
): SaveCitationInput[] {
  const seen = new Set<string>();
  const citations: SaveCitationInput[] = [];

  for (const clauseId of clauseIds) {
    if (seen.has(clauseId)) continue;
    seen.add(clauseId);

    const docInfo = clauseDocMap.get(clauseId);
    const ret = retrievedMap.get(clauseId);
    if (!docInfo && !ret) continue;

    citations.push({
      clauseId,
      documentTitle: docInfo?.documentTitle ?? 'Policy Document',
      sectionNo: docInfo?.sectionNo ?? (ret?.sectionNo || null),
      excerpt: buildExcerpt(docInfo?.body ?? ret?.body ?? ''),
      similarityScore: ret ? ret.score : defaultScore,
    });
  }

  return citations;
}

function parseAskPolicyJsonOutput(rawContent: string): {
  answer: string;
  citedClauseIds: string[];
  followUpSuggestions: string[];
} {
  let trimmed = rawContent.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced && fenced[1]) {
    trimmed = fenced[1].trim();
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      answer?: unknown;
      summary?: unknown;
      citedClauseIds?: unknown;
      followUpSuggestions?: unknown;
    };
    const answerText =
      typeof parsed.answer === 'string' && parsed.answer.trim().length > 0
        ? parsed.answer.trim()
        : typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
          ? parsed.summary.trim()
          : rawContent.trim();

    const citedClauseIds = Array.isArray(parsed.citedClauseIds)
      ? parsed.citedClauseIds.filter((c): c is string => typeof c === 'string')
      : [];

    const followUpSuggestions = Array.isArray(parsed.followUpSuggestions)
      ? parsed.followUpSuggestions.filter((s): s is string => typeof s === 'string')
      : [];

    return {
      answer: answerText || rawContent,
      citedClauseIds,
      followUpSuggestions,
    };
  } catch {
    return {
      answer: rawContent.trim() || 'Grounded policy guidance generated.',
      citedClauseIds: [],
      followUpSuggestions: [],
    };
  }
}

/**
 * Omni-Channel Compliance Coaching & "Ask the Policy" Service (`FR-5.1`, `FR-5.4`, `FR-5.6`, `FR-5.7`, `UC-09`, `UC-12`).
 */
export class CoachingService implements CoachingOversightPort {
  private abstentionEscalator?: AbstentionEscalationHandler;

  constructor(private readonly deps: CoachingServiceDeps) {
    this.abstentionEscalator = deps.onAbstentionEscalation;
  }

  public setAbstentionEscalationHandler(handler: AbstentionEscalationHandler): void {
    this.abstentionEscalator = handler;
  }

  public async getFlagForOversight(
    tenantId: string,
    flagId: string,
  ): Promise<OversightFlagRecord | null> {
    return (await this.deps.repository.getFlagForOversight?.(tenantId, flagId)) ?? null;
  }

  public async getFlagDetailsForOversight(
    tenantId: string,
    flagIds: string[],
  ): Promise<Map<string, EscalationCaseDetailDto>> {
    return (
      (await this.deps.repository.getFlagDetailsForOversight?.(tenantId, flagIds)) ?? new Map()
    );
  }

  public async getSubmissionOwnerId(
    tenantId: string,
    submissionId: string,
  ): Promise<string | null> {
    return (await this.deps.repository.getSubmissionOwnerId?.(tenantId, submissionId)) ?? null;
  }

  public async updateFlagOverrideOutcome(
    tenantId: string,
    input: FlagOverrideOutcomeInput,
  ): Promise<void> {
    await this.deps.repository.updateFlagOverrideOutcome?.(tenantId, input);
  }

  public async applyVerdictOutcome(tenantId: string, input: VerdictOutcomeInput): Promise<void> {
    await this.deps.repository.applyVerdictOutcome?.(tenantId, input);
  }

  public async listChecks(
    tenantId: string,
    options: { userId?: string; limit?: number } = {},
  ): Promise<CoachingCheckSummaryDto[]> {
    if (!this.deps.repository.listChecks) {
      return [];
    }
    return this.deps.repository.listChecks(tenantId, options);
  }

  public async getCheckById(tenantId: string, checkId: string): Promise<CoachingCheckResponse> {
    const existing = await this.deps.repository.getCheckById(tenantId, checkId, getAdvisoryNotice);
    if (!existing) {
      throw new NotFoundError('Coaching check not found');
    }
    return existing;
  }

  /**
   * Executes SRDS Algorithm 1 for a submitted agent task form:
   * 1. `PIIShield.mask` submission fields
   * 2. `RuleEngine.evaluateTaskSubmission` active JSON-Logic rules
   * 3. If rules are decisive (`tierUsed = RULES`), return rule flags + hydrated clause citations
   * 4. Otherwise: embed query -> PostgreSQL hybrid search -> `/retrieve` -> `AIGovernanceFacade.runGovernedCompletion`
   *    (SemanticCache and deep NLI entailment deferred with explicit `TODO` markers)
   * 5. Persist `Submission`, `CoachingCheck`, `Flag[]`, `Citation[]`, publish `COACHING_CHECK_COMPLETED`
   */
  public async submitCheck(
    tenantId: string,
    userId: string,
    input: SubmitCoachingCheckRequest,
  ): Promise<CoachingCheckResponse> {
    if (input.idempotencyKey) {
      const existing = await this.deps.repository.findByIdempotencyKey(
        tenantId,
        input.idempotencyKey,
        getAdvisoryNotice,
      );
      if (existing) {
        return existing;
      }
    }

    const language = input.language ?? Language.EN;
    const advisoryNotice = getAdvisoryNotice(language);

    // Algorithm 1 line 1: mask PII before AI search or prompts
    const { maskedValue: maskedFields } = this.deps.aiGovernance.maskObject(input.fields);

    // Algorithm 1 line 2: deterministic active JSON-Logic rule evaluation
    const activeRules = await this.deps.ruleEngine.getActiveEvaluatableRules(
      tenantId,
      input.taskType,
    );
    const ruleBatch = await this.deps.ruleEngine.evaluateTaskSubmission(
      tenantId,
      input.taskType,
      input.fields,
    );

    // TODO(FR-4.1, Algorithm 1 line 6-7 & 17): SemanticCache lookup/store skipped for Phase 1 scope.

    const rulesDecisive = ruleBatch.evaluatedCount > 0 && !hasNarrativeTextFields(input.fields);

    let saved: CoachingCheckResponse;

    if (rulesDecisive) {
      // Algorithm 1 lines 3-4: Deterministic rules resolve the submission without calling LLM/retrieval.
      const allCitedIds = ruleBatch.triggeredFlags.flatMap((f) => f.citedClauseIds);
      const clauseDocs = await this.deps.policyRetrieval.getClausesWithDocumentsByIds(
        tenantId,
        allCitedIds,
      );
      const clauseDocMap = new Map(clauseDocs.map((c) => [c.clauseId, c]));
      const emptyRetrieved = new Map<string, RetrievedClause>();

      const flags: SaveFlagInput[] = ruleBatch.triggeredFlags.map((flag) => ({
        ruleId: flag.ruleId,
        fieldName: flag.referencedFields[0] ?? null,
        severity: flag.severity,
        status: FlagStatus.OPEN,
        reason: flag.message,
        nonOverridable: flag.nonOverridable,
        confidence: 1,
        citations: hydrateCitations(flag.citedClauseIds, clauseDocMap, emptyRetrieved, 1),
      }));

      const checkStatus = flags.length > 0 ? CheckStatus.FLAGGED : CheckStatus.COMPLIANT;
      const submissionStatus =
        flags.length > 0 ? SubmissionStatus.FLAGGED : SubmissionStatus.COMPLIANT;
      const suggestions =
        flags.length > 0
          ? flags.map((f) => f.reason)
          : [getDeterministicPassMessage(language)];

      saved = await this.deps.repository.saveCheckResult({
        tenantId,
        userId,
        policyPackId: input.policyPackId ?? null,
        taskType: input.taskType,
        fields: input.fields,
        language,
        idempotencyKey: input.idempotencyKey,
        submissionStatus,
        checkStatus,
        tierUsed: ModelTier.RULES,
        confidence: 1,
        abstained: false,
        suggestions,
        flags,
        advisoryNotice,
      });
    } else {
      // Algorithm 1 lines 9-23: Hybrid Retrieval + Governed LLM Completion + Validator + Algorithm 2 Scorer
      const searchQuery = buildSearchQueryFromMaskedSubmission(input.taskType, maskedFields);
      const embedRes = await this.deps.aiGovernance.embedTexts({
        tenantId,
        texts: [searchQuery],
        mode: 'query',
      });
      const queryVector = embedRes.embeddings[0] ?? [];

      const candidates =
        queryVector.length > 0
          ? await this.deps.policyRetrieval.searchHybridClauseCandidates(
              tenantId,
              searchQuery,
              queryVector,
              input.policyPackId,
              20,
            )
          : [];

      const candidateMap = new Map<string, ClauseDocumentInfo>(
        candidates.map((c) => [c.clauseId, c]),
      );

      let retrievedClauses: RetrievedClause[] = [];
      if (candidates.length > 0) {
        const retrieveRes = await this.deps.aiGovernance.retrieveClauses({
          tenantId,
          query: searchQuery,
          candidates: candidates.map((c) => ({
            clauseId: c.clauseId,
            sectionNo: c.sectionNo ?? '',
            heading: c.heading ?? '',
            body: c.body,
            keywordRank: c.keywordRank,
            vectorRank: c.vectorRank,
          })),
          topK: 8,
        });
        retrievedClauses = retrieveRes.results;
      }

      const retrievedMap = new Map(retrievedClauses.map((r) => [r.clauseId, r]));

      const ruleById = new Map(activeRules.map((r) => [r.ruleId, r]));
      const triggeredSignals: EvaluatedRuleSignal[] = ruleBatch.triggeredFlags.map((f) => ({
        ruleId: f.ruleId,
        ruleName: f.ruleName,
        fieldName: f.referencedFields[0] ?? null,
        severity: f.severity,
        violated: true,
        reason: f.message,
        nonOverridable: f.nonOverridable,
        clauseIds: f.citedClauseIds,
      }));
      const passingSignals: EvaluatedRuleSignal[] = ruleBatch.passedRuleIds
        .map((ruleId): EvaluatedRuleSignal | null => {
          const r = ruleById.get(ruleId);
          if (!r) return null;
          return {
            ruleId: r.ruleId,
            ruleName: r.name,
            fieldName: null,
            severity: r.severity,
            violated: false,
            reason: r.message,
            nonOverridable: r.nonOverridable,
            clauseIds: r.citedClauseIds,
          };
        })
        .filter((item): item is EvaluatedRuleSignal => item !== null);

      const ruleClauseIds = activeRules.flatMap((r) => r.citedClauseIds);
      const validClauseIds = Array.from(
        new Set([...retrievedClauses.map((r) => r.clauseId), ...ruleClauseIds]),
      );

      if (ruleClauseIds.length > 0) {
        const extraRuleClauses = await this.deps.policyRetrieval.getClausesWithDocumentsByIds(
          tenantId,
          ruleClauseIds,
        );
        for (const extra of extraRuleClauses) {
          if (!candidateMap.has(extra.clauseId)) {
            candidateMap.set(extra.clauseId, extra);
          }
        }
      }

      const clausesPromptContext =
        retrievedClauses.length > 0
          ? retrievedClauses
              .map(
                (r) =>
                  `Clause ${r.clauseId} [${r.sectionNo || 'N/A'} ${r.heading || ''}]: ${r.body}`,
              )
              .join('\n')
          : 'No matching policy clauses retrieved.';

      // TODO(FR-4.6, Algorithm 2 line 4): Cross-encoder/NLI entailment verification (sGnd) deferred;
      // using AIGovernanceFacade default grounding & citation verification for current scope.
      const completion = await this.deps.aiGovernance.runGovernedCompletion({
        tenantId,
        actorUserId: userId,
        jsonMode: true,
        messages: [
          {
            role: 'system',
            content: [
              'You are a compliance coaching assistant evaluating an agent submission against policy clauses.',
              getLanguageInstruction(language),
              'Return ONLY valid JSON: {"summary": string, "compliantClaim": boolean, "suggestions": string[], "citedClauseIds": string[], "flags": [{"ruleId": null, "fieldName": string|null, "severity": "INFO|LOW|MEDIUM|HIGH|CRITICAL", "reason": string, "citedClauseIds": string[]}]}.',
              'Only cite clause UUIDs listed in the Retrieved Policy Clauses context.',
            ].join('\n'),
          },
          {
            role: 'user',
            content: `Task Type: ${input.taskType}\nSubmission Fields: ${JSON.stringify(maskedFields)}\n\nRetrieved Policy Clauses:\n${clausesPromptContext}`,
          },
        ],
        ruleSignals: [...triggeredSignals, ...passingSignals],
        submissionFields: input.fields,
        citedClauses: retrievedClauses.map((r) => ({ clauseId: r.clauseId, score: r.score })),
        validClauseIds,
      });

      const flags: SaveFlagInput[] = completion.flags.map((flag, idx) => ({
        ruleId: flag.ruleId,
        fieldName: flag.fieldName,
        severity: flag.severity,
        status: completion.abstained && idx === 0 ? FlagStatus.ESCALATED : FlagStatus.OPEN,
        reason: flag.reason,
        nonOverridable: flag.nonOverridable,
        confidence: completion.confidence.score,
        citations: hydrateCitations(
          flag.citedClauseIds.length > 0 ? flag.citedClauseIds : completion.citedClauseIds,
          candidateMap,
          retrievedMap,
          retrievedClauses[0]?.score ?? completion.confidence.score,
        ),
      }));

      // SRDS Algorithm 1 lines 21-22: ensure an escalation anchor Flag exists when abstained with zero flags.
      if (completion.abstained && flags.length === 0) {
        flags.push({
          ruleId: null,
          fieldName: null,
          severity: Severity.HIGH,
          status: FlagStatus.ESCALATED,
          reason: getAbstentionReviewReason(language),
          nonOverridable: false,
          confidence: completion.confidence.score,
          citations: hydrateCitations(
            completion.citedClauseIds,
            candidateMap,
            retrievedMap,
            retrievedClauses[0]?.score ?? completion.confidence.score,
          ),
        });
      }

      const submissionStatus = completion.abstained
        ? SubmissionStatus.ESCALATED
        : flags.length > 0
          ? SubmissionStatus.FLAGGED
          : SubmissionStatus.COMPLIANT;

      saved = await this.deps.repository.saveCheckResult({
        tenantId,
        userId,
        policyPackId: input.policyPackId ?? null,
        taskType: input.taskType,
        fields: input.fields,
        language,
        idempotencyKey: input.idempotencyKey,
        submissionStatus,
        checkStatus: completion.effectiveStatus,
        tierUsed: completion.tierUsed,
        confidence: completion.confidence.score,
        abstained: completion.abstained,
        suggestions:
          completion.suggestions.length > 0 ? completion.suggestions : [completion.summary],
        flags,
        advisoryNotice,
      });

      // Algorithm 1 line 22: an abstained check goes to the human reviewer queue.
      const anchorFlag = saved.flags[0];
      if (completion.abstained && this.abstentionEscalator && anchorFlag) {
        await this.abstentionEscalator({
          tenantId,
          submissionId: saved.submissionId,
          flagId: anchorFlag.id,
          severity: anchorFlag.severity,
          actorUserId: userId,
        });
      }
    }

    await this.deps.eventBus.publish(
      createDomainEvent({
        type: DomainEventTypes.COACHING_CHECK_COMPLETED,
        tenantId,
        actorUserId: userId,
        payload: {
          submissionId: saved.submissionId,
          checkId: saved.checkId,
          checkStatus: saved.checkStatus,
          tierUsed: saved.tierUsed,
          confidence: saved.confidence,
          abstained: saved.abstained,
          flagCount: saved.flags.length,
        },
      }),
    );

    return saved;
  }

  /**
   * Grounded "Ask the Policy" Q&A copilot (`FR-5.4`, `FR-5.6`, `FR-5.7`, `UC-12`):
   * - Hybrid search + `/retrieve` re-ranking & scope check
   * - Politely declines when `/retrieve` returns `inScope === false` (or no clauses exist)
   * - Synthesizes grounded answer strictly from retrieved clauses with source citations in `en`/`ur`/`roman_urdu`
   */
  public async askPolicy(
    tenantId: string,
    userId: string,
    input: AskPolicyRequest,
  ): Promise<AskPolicyResponse> {
    const language = input.language ?? Language.EN;
    const advisoryNotice = getAdvisoryNotice(language);

    const { maskedText: maskedQuestion } = this.deps.aiGovernance.maskText(input.question);
    const embedRes = await this.deps.aiGovernance.embedTexts({
      tenantId,
      texts: [maskedQuestion],
      mode: 'query',
    });
    const queryVector = embedRes.embeddings[0] ?? [];

    const candidates =
      queryVector.length > 0
        ? await this.deps.policyRetrieval.searchHybridClauseCandidates(
            tenantId,
            maskedQuestion,
            queryVector,
            input.policyPackId,
            20,
          )
        : [];

    if (candidates.length === 0) {
      const decline = getOutOfScopeDeclineMessage(language);
      return {
        answer: decline.answer,
        declinedOutOfScope: true,
        confidence: 0,
        abstained: false,
        citations: [],
        followUpSuggestions: decline.followUpSuggestions,
        tierUsed: ModelTier.LOCAL,
        advisoryNotice,
      };
    }

    const candidateMap = new Map<string, ClauseDocumentInfo>(
      candidates.map((c) => [c.clauseId, c]),
    );

    const retrieveRes = await this.deps.aiGovernance.retrieveClauses({
      tenantId,
      query: input.question,
      candidates: candidates.map((c) => ({
        clauseId: c.clauseId,
        sectionNo: c.sectionNo ?? '',
        heading: c.heading ?? '',
        body: c.body,
        keywordRank: c.keywordRank,
        vectorRank: c.vectorRank,
      })),
      topK: 5,
    });

    if (!retrieveRes.inScope || retrieveRes.results.length === 0) {
      const decline = getOutOfScopeDeclineMessage(language);
      return {
        answer: decline.answer,
        declinedOutOfScope: true,
        confidence: retrieveRes.bestScore,
        abstained: false,
        citations: [],
        followUpSuggestions: decline.followUpSuggestions,
        tierUsed: ModelTier.LOCAL,
        advisoryNotice,
      };
    }

    const retrievedMap = new Map(retrieveRes.results.map((r) => [r.clauseId, r]));
    const contextLines = retrieveRes.results
      .map(
        (r) =>
          `Clause ${r.clauseId} [${r.sectionNo || 'N/A'} ${r.heading || ''}] (score ${r.score.toFixed(2)}): ${r.body}`,
      )
      .join('\n');

    const completion = await this.deps.aiGovernance.runGovernedCompletion({
      tenantId,
      actorUserId: userId,
      jsonMode: true,
      messages: [
        {
          role: 'system',
          content: [
            'You are "Ask the Policy", an enterprise compliance copilot.',
            getLanguageInstruction(language),
            'Answer strictly using ONLY the provided Policy Clauses. Do not invent policy terms.',
            'Return ONLY valid JSON: {"answer": string, "citedClauseIds": string[], "followUpSuggestions": string[]}.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `Question: ${maskedQuestion}\n\nRetrieved Policy Clauses:\n${contextLines}`,
        },
      ],
      citedClauses: retrieveRes.results.map((r) => ({ clauseId: r.clauseId, score: r.score })),
      validClauseIds: retrieveRes.results.map((r) => r.clauseId),
    });

    const parsed = parseAskPolicyJsonOutput(completion.content);
    const validIds = new Set(retrieveRes.results.map((r) => r.clauseId));
    const citedIds = parsed.citedClauseIds.filter((id) => validIds.has(id));
    const finalClauseIds =
      citedIds.length > 0
        ? citedIds
        : completion.citedClauseIds.length > 0
          ? completion.citedClauseIds
          : retrieveRes.results.slice(0, 2).map((r) => r.clauseId);

    const citations: CitationDto[] = hydrateCitations(
      finalClauseIds,
      candidateMap,
      retrievedMap,
      retrieveRes.bestScore,
    );

    return {
      answer: parsed.answer,
      declinedOutOfScope: false,
      confidence: completion.confidence.score,
      abstained: completion.abstained,
      citations,
      followUpSuggestions: parsed.followUpSuggestions,
      tierUsed: completion.tierUsed,
      advisoryNotice,
    };
  }
}
