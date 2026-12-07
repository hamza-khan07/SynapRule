// TODO(UC-03, FR-4.1..4.7): AI Governance Settings screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function AdminGovernancePage() {
  return (
    <ModulePlaceholder
      title="AI Governance"
      description="Configure tenant AI confidence thresholds, daily and monthly spend budgets, and data sovereignty mode."
      scopeTag="UC-03 · FR-4.1..4.7"
    />
  );
}
