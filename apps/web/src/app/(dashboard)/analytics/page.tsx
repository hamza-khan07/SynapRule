// TODO(UC-17, FR-9.1): Analytics Dashboard screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function AnalyticsPage() {
  return (
    <ModulePlaceholder
      title="Analytics & Risk"
      description="Monitor adherence percentage, clause violation distribution, override ratio, and AI cost metrics."
      scopeTag="UC-17 · FR-9.1"
      endpoints={['GET /api/v1/analytics/kpis']}
    />
  );
}
