'use client';

// Admin Users (FR-C.3, FR-3.1): live tenant and cross-tenant user directory, creation, role update, and activation.

import * as React from 'react';
import {
  MoreHorizontal,
  Plus,
  SearchX,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserMinus,
  UserRoundX,
  UsersRound,
} from 'lucide-react';
import { RoleName, type RoleName as RoleNameT } from '@synaprule/shared';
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
import { UserFormDialog, type UserFormResult } from '@/components/admin/users/user-form-dialog';
import { useSession } from '@/components/shell/session-context';
import { Avatar } from '@/components/shell/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { tenantsApi, usersApi } from '@/lib/api/endpoints';
import { consumeQueryFlag } from '@/lib/form';
import { formatRelative } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/navigation';
import type { PreviewAdminUser } from '@/lib/preview';
import type { DisplayStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';

type StatusFilter = 'all' | 'active' | 'inactive';

const ADMIN_ROLES: ReadonlySet<RoleNameT> = new Set([
  RoleName.TENANT_ADMIN,
  RoleName.COMPLIANCE_OFFICER,
  RoleName.MANAGER,
  RoleName.AUDITOR,
]);

function userStatus(user: PreviewAdminUser): DisplayStatus {
  if (!user.isActive) return 'inactive';
  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) return 'locked';
  return 'active';
}

export default function AdminUsersPage() {
  const { user: me, isSuperAdmin, isTenantAdmin } = useSession();
  const canManage = isSuperAdmin || isTenantAdmin;

  const remote = useResource(
    async (): Promise<PreviewAdminUser[]> => {
      const items = isSuperAdmin ? await usersApi.listAdmin() : await usersApi.list();
      return items.map((u) => ({
        ...u,
        tenantName: u.tenantName ?? me.tenantSlug,
        lastLoginAt: u.lastLoginAt ?? null,
      }));
    },
    [isSuperAdmin, me.tenantSlug],
  );
  const tenants = useResource(isSuperAdmin ? () => tenantsApi.list() : null, [isSuperAdmin]);

  const [query, setQuery] = React.useState('');
  const [role, setRole] = React.useState<'all' | RoleNameT>('all');
  const [status, setStatus] = React.useState<StatusFilter>('all');
  const [formState, setFormState] = React.useState<{ mode: 'create' } | { mode: 'edit'; user: PreviewAdminUser } | null>(null);
  const [toggleTarget, setToggleTarget] = React.useState<PreviewAdminUser | null>(null);

  React.useEffect(() => {
    if (canManage && consumeQueryFlag('create')) setFormState({ mode: 'create' });
  }, [canManage]);

  const users = React.useMemo(() => remote.data ?? [], [remote.data]);
  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (role !== 'all' && u.role !== role) return false;
      if (status === 'active' && !u.isActive) return false;
      if (status === 'inactive' && u.isActive) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.tenantName.toLowerCase().includes(q)
      );
    });
  }, [users, query, role, status]);

  const stats = React.useMemo(() => {
    const admins = users.filter((u) => ADMIN_ROLES.has(u.role));
    return {
      total: users.length,
      admins: admins.length,
      active: users.filter((u) => u.isActive).length,
      inactive: users.filter((u) => !u.isActive).length,
    };
  }, [users]);

  const tenantOptions = React.useMemo(() => {
    if (!isSuperAdmin) {
      return [{ id: me.tenantId, name: me.tenantSlug }];
    }
    return (tenants.data ?? [])
      .filter((t) => t.slug !== 'platform')
      .map((t) => ({ id: t.id, name: t.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [isSuperAdmin, tenants.data, me.tenantId, me.tenantSlug]);

  async function applySave(result: UserFormResult) {
    try {
      if (result.mode === 'create') {
        const created = await usersApi.create({
          fullName: result.values.fullName,
          email: result.values.email,
          password: result.values.password,
          role: result.values.role,
          language: result.values.language,
          ...(isSuperAdmin ? { tenantId: result.values.tenantId } : {}),
        });
        const row: PreviewAdminUser = {
          ...created,
          tenantName: created.tenantName ?? result.values.tenantName,
          lastLoginAt: created.lastLoginAt ?? null,
        };
        remote.mutate((prev) => [row, ...(prev ?? [])]);
        toast.success(`${row.fullName} added`, {
          description: `Account created under ${row.tenantName}.`,
        });
      } else {
        const updated = await usersApi.update(result.userId, {
          fullName: result.values.fullName,
          role: result.values.role,
        });
        remote.mutate((prev) =>
          (prev ?? []).map((u) =>
            u.id === result.userId
              ? {
                  ...u,
                  ...updated,
                  tenantName: updated.tenantName ?? u.tenantName,
                  lastLoginAt: updated.lastLoginAt ?? u.lastLoginAt,
                }
              : u,
          ),
        );
        toast.success('User updated', {
          description: `${updated.fullName} now has role ${ROLE_LABELS[updated.role]}.`,
        });
      }
    } catch (err) {
      toast.error('Unable to save user', { description: describeApiError(err) });
      throw err;
    }
  }

  async function applyToggle() {
    if (!toggleTarget) return;
    const next = !toggleTarget.isActive;
    try {
      const updated = await usersApi.update(toggleTarget.id, { isActive: next });
      remote.mutate((prev) =>
        (prev ?? []).map((u) =>
          u.id === toggleTarget.id
            ? {
                ...u,
                ...updated,
                tenantName: updated.tenantName ?? u.tenantName,
                lastLoginAt: updated.lastLoginAt ?? u.lastLoginAt,
              }
            : u,
        ),
      );
      toast.success(next ? `${toggleTarget.fullName} activated` : `${toggleTarget.fullName} deactivated`);
    } catch (err) {
      toast.error('Account status update failed', { description: describeApiError(err) });
      throw err;
    }
  }

  const filtersActive = query !== '' || role !== 'all' || status !== 'all';

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Admin Users"
        meta={<DataSourcePill source="live" />}
        description="Manage who can administer each workspace, what their role allows, and whether their account can sign in."
        actions={
          canManage ? (
            <Button onClick={() => setFormState({ mode: 'create' })}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add admin user
            </Button>
          ) : undefined
        }
      />

      <StatStrip
        loading={remote.initialLoading}
        items={[
          { label: 'Total users', value: stats.total, icon: UsersRound },
          { label: 'Administrators', value: stats.admins, icon: ShieldCheck, hint: 'Admin, compliance, manager, auditor' },
          { label: 'Active', value: stats.active, tone: 'success', icon: UserCheck },
          { label: 'Inactive', value: stats.inactive, tone: stats.inactive ? 'warning' : 'default', icon: UserRoundX },
        ]}
      />

      <Panel
        title="Accounts"
        description={remote.data ? `${filtered.length} of ${users.length} shown` : undefined}
        toolbar={
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
            <SearchInput value={query} onChange={setQuery} label="Search users" placeholder="Search name, email or tenant" className="md:w-72" />
            <Select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value as 'all' | RoleNameT)} className="h-8 md:w-48">
              <option value="all">All roles</option>
              {Object.values(RoleName)
                .filter((r) => r !== RoleName.PLATFORM_SUPER_ADMIN)
                .map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
            </Select>
            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="h-8 md:w-40">
              <option value="all">Any status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </div>
        }
      >
        {remote.initialLoading ? (
          <TableSkeleton columns={6} />
        ) : remote.error ? (
          <ErrorState message={describeApiError(remote.error)} onRetry={() => void remote.reload()} />
        ) : users.length === 0 ? (
          <EmptyState
            icon={UsersRound}
            title="No users in this workspace yet"
            description="Add the first administrator to start delegating policy and rule management."
            action={
              <Button onClick={() => setFormState({ mode: 'create' })}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add admin user
              </Button>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No users match these filters"
            description="Try another name or email, or clear the filters."
            action={
              filtersActive ? (
                <Button variant="outline" size="sm" onClick={() => { setQuery(''); setRole('all'); setStatus('all'); }}>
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
                  <TableHead>User</TableHead>
                  <TableHead className="hidden md:table-cell">Assigned tenant</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden lg:table-cell">Last sign-in</TableHead>
                  <TableHead className="w-12">
                    <span className="visually-hidden">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => {
                  const isMe = u.id === me.id;
                  return (
                    <TableRow key={u.id} className="hover:bg-[hsl(220_20%_97.5%)]">
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar name={u.fullName} size="lg" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 truncate font-medium">
                              {u.fullName}
                              {isMe ? <Badge variant="outline" className="px-1.5 py-0 text-[11px]">You</Badge> : null}
                              {u.previewOnly ? (
                                <Badge variant="warning" className="px-1.5 py-0 text-[11px]">Unsaved</Badge>
                              ) : null}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{u.tenantName}</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          {u.role === RoleName.TENANT_ADMIN ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          ) : null}
                          {ROLE_LABELS[u.role]}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={userStatus(u)} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                        {u.lastLoginAt ? formatRelative(u.lastLoginAt) : 'Never'}
                      </TableCell>
                      <TableCell>
                        {canManage ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.fullName}`}>
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                              <DropdownMenuItem onSelect={() => setFormState({ mode: 'edit', user: u })}>
                                <UserCog aria-hidden="true" /> Edit role & permissions
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              {u.isActive ? (
                                <DropdownMenuItem tone="danger" disabled={isMe} onSelect={() => setToggleTarget(u)}>
                                  <UserMinus aria-hidden="true" /> Deactivate account
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem onSelect={() => setToggleTarget(u)}>
                                  <UserCheck aria-hidden="true" /> Activate account
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <UserFormDialog
        state={formState}
        onOpenChange={(open) => (!open ? setFormState(null) : undefined)}
        tenantOptions={tenantOptions}
        existingEmails={users.map((u) => u.email.toLowerCase())}
        onSubmit={applySave}
      />

      <ConfirmDialog
        open={toggleTarget !== null}
        onOpenChange={(open) => (!open ? setToggleTarget(null) : undefined)}
        tone={toggleTarget?.isActive ? 'danger' : 'default'}
        title={toggleTarget?.isActive ? `Deactivate ${toggleTarget.fullName}?` : `Activate ${toggleTarget?.fullName ?? ''}?`}
        description={
          toggleTarget?.isActive
            ? 'They will be signed out and unable to sign in. Their audit history is kept.'
            : 'They will be able to sign in again with their existing credentials.'
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate account' : 'Activate account'}
        onConfirm={applyToggle}
      />
    </section>
  );
}
