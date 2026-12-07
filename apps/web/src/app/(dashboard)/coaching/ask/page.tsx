// TODO(UC-12, FR-5.6, FR-5.7): Ask the Policy Chat screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function CoachingAskPage() {
  return (
    <ModulePlaceholder
      title="Ask the Policy"
      description="Ask policy questions in English, Urdu, or Roman-Urdu with cited clause evidence and scope gating."
      scopeTag="UC-12 · FR-5.6 / FR-5.7"
      endpoints={['POST /api/v1/coaching/ask']}
    />
  );
}
