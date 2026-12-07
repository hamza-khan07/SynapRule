'use client';

import * as React from 'react';
import { AlertTriangle, ShieldQuestion } from 'lucide-react';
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
import { cn } from '@/lib/utils';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  tone?: 'default' | 'danger';
  /** Show a reason textarea. `required` enforces 3–500 characters (API constraint). */
  reason?: { label: string; placeholder?: string; required?: boolean };
  /** Extra content shown between description and reason (e.g. impact summary). */
  children?: React.ReactNode;
  onConfirm: (reason: string | undefined) => Promise<void> | void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = 'default',
  reason,
  children,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = React.useState(false);
  const [reasonText, setReasonText] = React.useState('');
  const [reasonError, setReasonError] = React.useState<string | null>(null);
  const reasonId = React.useId();

  React.useEffect(() => {
    if (open) {
      setReasonText('');
      setReasonError(null);
      setBusy(false);
    }
  }, [open]);

  async function handleConfirm() {
    const trimmed = reasonText.trim();
    if (reason) {
      if (reason.required && trimmed.length < 3) {
        setReasonError('Enter a reason of at least 3 characters.');
        return;
      }
      if (trimmed.length > 0 && trimmed.length < 3) {
        setReasonError('A reason must be at least 3 characters, or leave it empty.');
        return;
      }
      if (trimmed.length > 500) {
        setReasonError('Keep the reason under 500 characters.');
        return;
      }
    }
    setBusy(true);
    try {
      await onConfirm(trimmed.length > 0 ? trimmed : undefined);
      onOpenChange(false);
    } catch {
      // The caller surfaces the error (toast); keep the dialog open for a retry.
    } finally {
      setBusy(false);
    }
  }

  const Icon = tone === 'danger' ? AlertTriangle : ShieldQuestion;

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent size="sm" role="alertdialog">
        <DialogHeader className="flex-row items-start gap-3.5 pr-6">
          <div
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
              tone === 'danger' ? 'border-danger/20 bg-danger-soft text-danger' : 'border-info/20 bg-info-soft text-info',
            )}
          >
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </DialogHeader>
        {children || reason ? (
          <DialogBody className="space-y-4 pb-5">
            {children}
            {reason ? (
              <Field
                id={reasonId}
                label={reason.label}
                optional={!reason.required}
                required={reason.required}
                error={reasonError}
                hint="Recorded in the tamper-evident audit ledger."
              >
                {(props) => (
                  <Textarea
                    {...props}
                    rows={3}
                    value={reasonText}
                    placeholder={reason.placeholder}
                    onChange={(e) => {
                      setReasonText(e.target.value);
                      if (reasonError) setReasonError(null);
                    }}
                  />
                )}
              </Field>
            ) : null}
          </DialogBody>
        ) : (
          <div className="h-3" />
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={tone === 'danger' ? 'destructive' : 'default'} loading={busy} onClick={handleConfirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
