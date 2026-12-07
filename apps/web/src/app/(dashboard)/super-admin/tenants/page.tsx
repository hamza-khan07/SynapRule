// TODO(UC-02, FR-3.1): Tenant Management screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function SuperAdminTenantsPage() {
  return (
    <ModulePlaceholder
      title="Tenant Workspaces"
      description="Provision multi-tenant workspaces and manage active or suspended tenant lifecycle states."
      scopeTag="UC-02 · FR-3.1"
      endpoints={[
        'GET /api/v1/tenants',
        'POST /api/v1/tenants',
        'POST /api/v1/tenants/:tenantId/suspend',
        'POST /api/v1/tenants/:tenantId/reactivate',
      ]}
    />
  );
}
