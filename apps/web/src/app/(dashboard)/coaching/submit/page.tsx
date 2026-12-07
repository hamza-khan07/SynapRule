// TODO(UC-09, FR-5.1): Task Form with In-line Coaching screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function CoachingSubmitPage() {
  return (
    <ModulePlaceholder
      title="Submit Task Check"
      description="Run pre-submission compliance checks combining deterministic rules and governed policy retrieval."
      scopeTag="UC-09 · FR-5.1"
      endpoints={['POST /api/v1/checks', 'GET /api/v1/checks/:checkId']}
    />
  );
}
