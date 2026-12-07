// TODO(UC-05, FR-1.1..1.5, FR-1.8): Policy Pack Manager screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function AdminPoliciesPage() {
  return (
    <ModulePlaceholder
      title="Policy Packs"
      description="Create compliance policy packs and upload PDF or DOCX SOP documents for clause indexing."
      scopeTag="UC-05 · FR-1.1 / FR-1.8"
      endpoints={[
        'GET /api/v1/policies/packs',
        'POST /api/v1/policies/packs',
        'POST /api/v1/policies/packs/:packId/upload',
        'GET /api/v1/policies/documents',
      ]}
    />
  );
}
