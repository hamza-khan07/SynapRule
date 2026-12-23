import { FlagStatus, SubmissionStatus } from '@synaprule/shared';

/**
 * Submission status after one flag changed, taking every flag of the submission into account
 * (SRDS Table 5.5). A rejection is final, an escalated flag keeps the hold, and a submission
 * with open flags is not cleared.
 */
export function resolveSubmissionStatus(
  requested: SubmissionStatus,
  flagStatuses: readonly FlagStatus[],
): SubmissionStatus {
  if (flagStatuses.includes(FlagStatus.OVERRIDDEN_AND_REJECTED)) {
    return SubmissionStatus.REJECTED;
  }
  if (flagStatuses.includes(FlagStatus.ESCALATED)) {
    return SubmissionStatus.ESCALATED;
  }
  if (requested !== SubmissionStatus.DRAFT && flagStatuses.includes(FlagStatus.OPEN)) {
    return SubmissionStatus.FLAGGED;
  }
  return requested;
}
