import { describe, expect, it } from 'vitest';
import { FlagStatus, SubmissionStatus } from '@synaprule/shared';
import { resolveSubmissionStatus } from '../../src/modules/coaching/submission-status.js';

describe('resolveSubmissionStatus', () => {
  const { OPEN, OVERRIDDEN, ESCALATED, OVERRIDDEN_AND_REJECTED } = FlagStatus;

  it.each([
    [SubmissionStatus.OVERRIDDEN, [OVERRIDDEN], SubmissionStatus.OVERRIDDEN],
    [SubmissionStatus.OVERRIDDEN, [OVERRIDDEN, ESCALATED], SubmissionStatus.ESCALATED],
    [SubmissionStatus.OVERRIDDEN, [OVERRIDDEN, OPEN], SubmissionStatus.FLAGGED],
    [SubmissionStatus.OVERRIDDEN, [OVERRIDDEN, OVERRIDDEN_AND_REJECTED], SubmissionStatus.REJECTED],
    [SubmissionStatus.APPROVED, [OVERRIDDEN, OVERRIDDEN], SubmissionStatus.APPROVED],
    [SubmissionStatus.APPROVED, [OVERRIDDEN, ESCALATED], SubmissionStatus.ESCALATED],
    [SubmissionStatus.APPROVED, [OVERRIDDEN, OPEN], SubmissionStatus.FLAGGED],
    [SubmissionStatus.DRAFT, [OPEN], SubmissionStatus.DRAFT],
    [SubmissionStatus.DRAFT, [OPEN, ESCALATED], SubmissionStatus.ESCALATED],
    [SubmissionStatus.REJECTED, [OVERRIDDEN_AND_REJECTED, ESCALATED], SubmissionStatus.REJECTED],
  ])('%s with flags %j gives %s', (requested, flags, expected) => {
    expect(resolveSubmissionStatus(requested, flags)).toBe(expected);
  });
});
