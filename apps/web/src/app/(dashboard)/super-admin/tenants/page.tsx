'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  Clock3,
  Eye,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  Plus,
  SearchX,
  SlidersHorizontal,
} from 'lucide-react';
import { SectorType, TenantStatus, type SectorType as SectorTypeT, type TenantDto } from '@synaprule/shared';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import {
  DataSourcePill,
  EmptyState,
  ErrorState,
  PageHeader,
  Panel,
  SearchInput,
  StatStrip,
  TableSkeleton,
} from '@/components/admin/page';
import { StatusBadge } from '@/components/admin/status-badge';
import { CreateTenantDialog } from '@/components/admin/tenants/create-tenant-dialog';
import { TenantMonogram } from '@/components/admin/tenants/monogram';
import { TenantDrawer } from '@/components/admin/tenants/tenant-drawer';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { Segmented } from '@/components/ui/primitives';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { tenantsApi } from '@/lib/api/endpoints';
import { consumeQueryFlag } from '@/lib/form';
import { formatDate, formatUsd, humanizeEnum } from '@/lib/format';
import { tenantDisplayStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';

type StatusFilter = 'all' | 'ACTIVE' | 'SUSPENDED';

export default function TenantManagementPage() {
  const tenants = useResource(() => tenantsApi.list(), []);
  const [query, setQuery] = React.useState('');
  const [status, setStatus] = React.useState<StatusFilter>('all');
  const [sector, setSector] = React.useState<'all' | SectorTypeT>('all');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [pendingAction, setPendingAction] = React.useState<{ tenant: TenantDto; kind: 'suspend' | 'reactivate' } | null>(
    null,
  );

  React.useEffect(() => {
    if (consumeQueryFlag('create')) setCreateOpen(true);
  }, []);

  const items = React.useMemo(() => tenants.data ?? [], [tenants.data]);
  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((t) => {
      if (status !== 'all' && t.status !== status) return false;
      if (sector !== 'all' && t.sector !== sector) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.slug.includes(q) || t.domain.toLowerCase().includes(q);
    });
  }, [items, query, status, sector]);

  const counts = React.useMemo(
    () => ({
      total: items.length,
      active: items.filter((t) => t.status === TenantStatus.ACTIVE).length,
      suspended: items.filter((t) => t.status === TenantStatus.SUSPENDED).length,
    }),
    [items],
  );

  const selected = items.find((t) => t.id === selectedId) ?? null;

  function replaceTenant(updated: TenantDto) {
    tenants.mutate((prev) => (prev ?? []).map((t) => (t.id === updated.id ? updated : t)));
  }

  async function runStatusChange(reason: string | undefined) {
    if (!pendingAction) return;
    const { tenant, kind } = pendingAction;
    try {
      const updated =
        kind === 'suspend'
          ? await tenantsApi.suspend(tenant.id, reason)
          : await tenantsApi.reactivate(tenant.id, reason);
      replaceTenant(updated);
      toast.success(kind === 'suspend' ? `${tenant.name} suspended` : `${tenant.name} reactivated`, {
        description:
          kind === 'suspend'
            ? 'Its users are signed out and cannot sign in until the tenant is reactivated.'
            : 'Users of this tenant can sign in again.',
      });
    } catch (err) {
      toast.error(kind === 'suspend' ? 'Could not suspend tenant' : 'Could not reactivate tenant', {
        description: describeApiError(err),
      });
      throw err;
    }
  }

  const filtersActive = query !== '' || status !== 'all' || sector !== 'all';

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Tenant Management"
        meta={<DataSourcePill source="live" />}
        description="Provision isolated organization workspaces, control their lifecycle, and review the AI governance defaults each tenant runs with."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add new tenant
          </Button>
        }
      />

      <StatStrip
        loading={tenants.initialLoading}
        items={[
          { label: 'Total tenants', value: counts.total, icon: Building2 },
          { label: 'Active', value: counts.active, tone: 'success', icon: CheckCircle2 },
          { label: 'Suspended', value: counts.suspended, tone: counts.suspended ? 'danger' : 'default', icon: PauseCircle },
          {
            label: 'Pending',
            value: '—',
            tone: 'muted',
            icon: Clock3,
            hint: 'Provisioning is synchronous today',
          },
        ]}
      />

      <Panel
        title="All tenants"
        description={tenants.data ? `${filtered.length} of ${items.length} shown` : undefined}
        toolbar={
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
            <SearchInput
              value={query}
              onChange={setQuery}
              label="Search tenants"
              placeholder="Search name, slug or domain"
              className="md:w-72"
            />
            <Segmented
              label="Filter by status"
              value={status}
              onValueChange={setStatus}
              options={[
                { value: 'all', label: 'All' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
            <Select
              aria-label="Filter by sector"
              value={sector}
              onChange={(e) => setSector(e.target.value as 'all' | SectorTypeT)}
              className="h-8 md:w-44"
            >
              <option value="all">All sectors</option>
              {Object.values(SectorType).map((s) => (
                <option key={s} value={s}>
                  {humanizeEnum(s)}
                </option>
              ))}
            </Select>
          </div>
        }
      >
        {tenants.initialLoading ? (
          <TableSkeleton columns={6} />
        ) : tenants.error ? (
          <ErrorState message={describeApiError(tenants.error)} onRetry={() => void tenants.reload()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No tenants yet"
            description="Provision the first organization workspace. Each tenant gets isolated data, its own admin, and AI budget limits."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add new tenant
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No tenants match these filters"
            description="Try a different search term or clear the filters."
            action={
              filtersActive ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setStatus('all');
                    setSector('all');
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead className="hidden md:table-cell">Organization domain</TableHead>
                  <TableHead className="hidden lg:table-cell">Sector</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">AI budget / month</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Created</TableHead>
                  <TableHead className="w-12">
                    <span className="visually-hidden">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((tenant) => (
                  <TableRow key={tenant.id} interactive onClick={() => setSelectedId(tenant.id)}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <TenantMonogram name={tenant.name} />
                        <div className="min-w-0">
                          <button
                            type="button"
                            className="block truncate text-left font-medium hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(tenant.id);
                            }}
                          >
                            {tenant.name}
                          </button>
                          <p className="truncate font-mono text-xs text-muted-foreground">{tenant.slug}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{tenant.domain}</TableCell>
                    <TableCell className="hidden lg:table-cell">{humanizeEnum(tenant.sector)}</TableCell>
                    <TableCell className="tabular hidden text-right lg:table-cell">{formatUsd(tenant.budgetMonthly)}</TableCell>
                    <TableCell>
                      <StatusBadge status={tenantDisplayStatus(tenant.status)} />
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                      {formatDate(tenant.createdAt)}
                    </TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <TenantActions
                        tenant={tenant}
                        onView={() => setSelectedId(tenant.id)}
                        onSuspend={() => setPendingAction({ tenant, kind: 'suspend' })}
                        onReactivate={() => setPendingAction({ tenant, kind: 'reactivate' })}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <CreateTenantDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(tenant) => {
          tenants.mutate((prev) => [tenant, ...(prev ?? [])]);
          setSelectedId(tenant.id);
        }}
      />

      <TenantDrawer
        tenant={selected}
        onOpenChange={(open) => (!open ? setSelectedId(null) : undefined)}
        onSuspend={(t) => setPendingAction({ tenant: t, kind: 'suspend' })}
        onReactivate={(t) => setPendingAction({ tenant: t, kind: 'reactivate' })}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => (!open ? setPendingAction(null) : undefined)}
        tone={pendingAction?.kind === 'suspend' ? 'danger' : 'default'}
        title={pendingAction?.kind === 'suspend' ? `Suspend ${pendingAction.tenant.name}?` : `Reactivate ${pendingAction?.tenant.name ?? ''}?`}
        description={
          pendingAction?.kind === 'suspend'
            ? 'Every user in this tenant is signed out immediately and blocked from signing in. Data is kept and the tenant can be reactivated at any time.'
            : 'Users of this tenant will be able to sign in again with their existing credentials.'
        }
        confirmLabel={pendingAction?.kind === 'suspend' ? 'Suspend tenant' : 'Reactivate tenant'}
        reason={{
          label: 'Reason',
          placeholder: pendingAction?.kind === 'suspend' ? 'e.g. Contract paused pending renewal' : 'e.g. Renewal signed',
        }}
        onConfirm={runStatusChange}
      />
    </section>
  );
}

function TenantActions({
  tenant,
  onView,
  onSuspend,
  onReactivate,
}: {
  tenant: TenantDto;
  onView: () => void;
  onSuspend: () => void;
  onReactivate: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${tenant.name}`}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onView}>
          <Eye aria-hidden="true" /> View details
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/admin/governance?tenant=${tenant.id}`}>
            <SlidersHorizontal aria-hidden="true" /> Edit governance
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {tenant.status === TenantStatus.ACTIVE ? (
          <DropdownMenuItem tone="danger" onSelect={onSuspend}>
            <PauseCircle aria-hidden="true" /> Suspend tenant
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={onReactivate}>
            <PlayCircle aria-hidden="true" /> Activate tenant
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
