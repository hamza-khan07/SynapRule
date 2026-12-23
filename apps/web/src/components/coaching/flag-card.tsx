'use client';

import * as React from 'react';
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Lock, ShieldAlert } from 'lucide-react';
import { OverrideFlagRequestSchema, type FlagDto, type Severity } from '@synaprule/shared';
import { SeverityBadge } from '@/components/admin/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { oversightApi } from '@/lib/api/endpoints';
import { contentLangProps, useLanguage, type MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { CitationList, ConfidenceMeter } from './citations';

const SEVERITY_ICON: Record<Severity, React.ComponentType<{ className?: string }>> = {
  INFO: Info,
  LOW: Info,
  MEDIUM: AlertTriangle,
  HIGH: AlertOctagon,
  CRITICAL: ShieldAlert,
};

const SEVERITY_RAIL: Record<Severity, string> = {
  INFO: 'border-l-muted-foreground/50',
  LOW: 'border-l-info',
  MEDIUM: 'border-l-warning',
  HIGH: 'border-l-danger',
  CRITICAL: 'border-l-danger',
};

/**
 * One compliance flag with its reason, confidence, cited clauses and an override action
 * (FR-4.6, FR-7.4). Rendered in-line under the field it concerns when `fieldName` is set.
 */
export function FlagCard({
  flag,
  onUpdated,
}: {
  flag: FlagDto;
  onUpdated: (flag: FlagDto) => void;
}) {
  const { t, language } = useLanguage();
  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const Icon = SEVERITY_ICON[flag.severity];
  const settled = flag.status !== 'OPEN';

  return (
    <div
      className={cn(
        'animate-fade-in rounded-lg border border-l-[3px] bg-card p-3.5 shadow-panel',
        SEVERITY_RAIL[flag.severity],
        settled && 'opacity-80',
      )}
    >
      <div className="flex flex-wrap items-start gap-2.5">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', flag.severity === 'MEDIUM' ? 'text-warning' : flag.severity === 'HIGH' || flag.severity === 'CRITICAL' ? 'text-danger' : 'text-info')} aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[13px] leading-6 text-foreground" {...contentLangProps(language)}>
          {flag.reason}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <SeverityBadge severity={flag.severity} />
          {flag.nonOverridable ? (
            <Badge variant="neutral" className="gap-1">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {t('common.blocking')}
            </Badge>
          ) : null}
          {settled ? (
            <Badge variant={flag.status === 'ESCALATED' ? 'warning' : flag.status === 'OVERRIDDEN_AND_REJECTED' ? 'danger' : 'success'} className="gap-1">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {t(`submit.flag.status.${flag.status}` as MessageKey)}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-3 ps-[26px]">
        <CitationList citations={flag.citations} compact />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ConfidenceMeter value={flag.confidence} />
          {!settled ? (
            flag.nonOverridable ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {t('submit.override.blocked')}
              </p>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setOverrideOpen(true)}>
                {t('submit.override')}
              </Button>
            )
          ) : null}
        </div>
      </div>

      <OverrideDialog
        open={overrideOpen}
        onOpenChange={setOverrideOpen}
        flag={flag}
        onDone={(status) => onUpdated({ ...flag, status })}
      />
    </div>
  );
}

function OverrideDialog({
  open,
  onOpenChange,
  flag,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flag: FlagDto;
  onDone: (status: FlagDto['status']) => void;
}) {
  const { t, dir, htmlLang } = useLanguage();
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setText('');
      setError(null);
    }
  }, [open]);

  async function submit() {
    const parsed = OverrideFlagRequestSchema.safeParse({ flagId: flag.id, justification: text });
    if (!parsed.success) {
      setError(t('submit.override.placeholder'));
      return;
    }
    setBusy(true);
    try {
      const result = await oversightApi.overrideFlag(flag.id, parsed.data.justification);
      toast.success(result.escalated ? t('submit.override.escalated') : t('submit.override.done'));
      onDone(result.status);
      onOpenChange(false);
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" lang={htmlLang} dir={dir}>
        <DialogHeader>
          <DialogTitle>{t('submit.override.title')}</DialogTitle>
          <DialogDescription>{t('submit.override.body')}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <p className="rounded-md border bg-muted/30 px-3 py-2 text-[13px] leading-6">{flag.reason}</p>
          <Field id={`override-${flag.id}`} label={t('submit.override.label')} error={error ?? undefined} required>
            {(props) => (
              <Textarea
                {...props}
                rows={4}
                value={text}
                maxLength={2000}
                placeholder={t('submit.override.placeholder')}
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) setError(null);
                }}
              />
            )}
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('submit.override.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
