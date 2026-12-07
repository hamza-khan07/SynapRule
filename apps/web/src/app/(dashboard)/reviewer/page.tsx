// TODO(UC-14, FR-7.4, FR-7.5, FR-7.7): Reviewer Console screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function ReviewerPage() {
  return (
    <ModulePlaceholder
      title="Reviewer Queue"
      description="Review SLA-prioritized escalated overrides and low-confidence abstentions with signed human verdicts."
      scopeTag="UC-14 · FR-7.4 / FR-7.5 / FR-7.7"
      endpoints={[
        'GET /api/v1/oversight/cases',
        'GET /api/v1/oversight/cases/:caseId',
        'POST /api/v1/oversight/cases/:caseId/verdict',
      ]}
    />
  );
}
