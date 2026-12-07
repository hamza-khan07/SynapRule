// TODO(UC-07, FR-3.5..3.7): Rule Studio screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function AdminRulesPage() {
  return (
    <ModulePlaceholder
      title="Rule Studio"
      description="Author JSON-Logic compliance rules, compile English or Urdu rules via AIGovernance, and manage activation versions."
      scopeTag="UC-07 · UC-08 · FR-3.5..3.7"
      endpoints={[
        'GET /api/v1/rules',
        'POST /api/v1/rules/compile',
        'POST /api/v1/rules',
        'POST /api/v1/rules/:ruleId/versions/:versionId/activate',
      ]}
    />
  );
}
