'use client';

import Link from 'next/link';
import { Globe2, PauseCircle, PlayCircle, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { TenantStatus, type TenantDto } from '@synaprule/shared';
import { DetailList } from '@/components/admin/page';
import { StatusBadge } from '@/components/admin/status-badge';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { formatDateTime, formatPercent, formatUsd, humanizeEnum } from '@/lib/format';
import { tenantDisplayStatus } from '@/lib/status';
import { TenantMonogram } from './monogram';

export function TenantDrawer({
  tenant,
  onOpenChange,
  onSuspend,
  onReactivate,
}: {
  tenant: TenantDto | null;
  onOpenChange: (open: boolean) => void;
  onSuspend: (tenant: TenantDto) => void;
  onReactivate: (tenant: TenantDto) => void;
}) {
  return (
    <Sheet open={tenant !== null} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby={undefined}>
        {tenant ? (
          <>
            <SheetHeader>
              <div className="flex items-center gap-3.5">
                <TenantMonogram name={tenant.name} size="lg" />
                <div className="min-w-0">
                  <SheetTitle className="truncate text-base font-semibold leading-6">{tenant.name}</SheetTitle>
                  <SheetDescription className="mt-0.5 flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {tenant.domain}
                  </SheetDescription>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <StatusBadge status={tenantDisplayStatus(tenant.status)} />
                <span className="rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs">{tenant.slug}</span>
                {tenant.dataSovereign ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-info/20 bg-info-soft px-2 py-0.5 text-xs font-medium text-info">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Data sovereign
                  </span>
                ) : null}
              </div>
            </SheetHeader>
            <SheetBody className="space-y-6">
              {tenant.status === TenantStatus.SUSPENDED ? (
                <Alert variant="destructive">
                  <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p>This tenant is suspended. Its users cannot sign in and active sessions were revoked.</p>
                </Alert>
              ) : null}

              <section className="space-y-2.5">
                <h3 className="text-[13px] font-semibold">Workspace</h3>
                <DetailList
                  items={[
                    { label: 'Tenant ID', value: <span className="font-mono text-xs">{tenant.id}</span> },
                    { label: 'Sector', value: humanizeEnum(tenant.sector) },
                    { label: 'Created', value: formatDateTime(tenant.createdAt) },
                    { label: 'Last updated', value: formatDateTime(tenant.updatedAt) },
                  ]}
                />
              </section>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold">AI governance</h3>
                  <Link href={`/admin/governance?tenant=${tenant.id}`} className="text-[13px] font-medium text-primary hover:underline">
                    Open governance
                  </Link>
                </div>
                <DetailList
                  items={[
                    { label: 'Daily budget', value: <span className="tabular">{formatUsd(tenant.budgetDaily)}</span> },
                    { label: 'Monthly budget', value: <span className="tabular">{formatUsd(tenant.budgetMonthly)}</span> },
                    { label: 'Confidence threshold', value: <span className="tabular">{formatPercent(tenant.confidenceThreshold)}</span> },
                    { label: 'Model routing', value: tenant.dataSovereign ? 'Local model only' : 'Local first, cloud fallback' },
                  ]}
                />
              </section>

              <p className="text-xs leading-4 text-muted-foreground">
                Name, domain and sector are fixed at provisioning. Status changes are recorded in the tenant&apos;s audit ledger.
              </p>
            </SheetBody>
            <SheetFooter>
              <Link href={`/admin/governance?tenant=${tenant.id}`} className={buttonVariants({ variant: 'outline' })}>
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                Edit governance
              </Link>
              {tenant.status === TenantStatus.ACTIVE ? (
                <Button variant="destructive" onClick={() => onSuspend(tenant)}>
                  <PauseCircle className="h-4 w-4" aria-hidden="true" />
                  Suspend tenant
                </Button>
              ) : (
                <Button onClick={() => onReactivate(tenant)}>
                  <PlayCircle className="h-4 w-4" aria-hidden="true" />
                  Activate tenant
                </Button>
              )}
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

