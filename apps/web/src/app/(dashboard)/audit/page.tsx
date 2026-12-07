// TODO(UC-18, FR-7.1, FR-7.2): Audit Console screen placeholder.
import { ModulePlaceholder } from '@/components/shell/module-placeholder';

export default function AuditPage() {
  return (
    <ModulePlaceholder
      title="Audit Ledger"
      description="Verify the tamper-evident per-tenant SHA-256 hash chain and Merkle checkpoints."
      scopeTag="UC-18 · FR-7.1 / FR-7.2"
      endpoints={['GET /api/v1/audit/ledger/verify']}
    />
  );
}
