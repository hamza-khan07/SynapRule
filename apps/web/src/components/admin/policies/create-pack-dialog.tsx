'use client';

import * as React from 'react';
import {
  CreatePolicyPackRequestSchema,
  SectorType,
  type CreatePolicyPackRequest,
  type PolicyPackDto,
  type SectorType as SectorTypeT,
} from '@synaprule/shared';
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
import { Input, Select, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { policiesApi } from '@/lib/api/endpoints';
import { apiFieldErrors, validateWith, type FieldErrors } from '@/lib/form';
import { humanizeEnum } from '@/lib/format';

type Key = keyof CreatePolicyPackRequest;

export function CreatePackDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (pack: PolicyPackDto) => void;
}) {
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [sector, setSector] = React.useState<SectorTypeT>(SectorType.BANKING);
  const [version, setVersion] = React.useState('1.0.0');
  const [errors, setErrors] = React.useState<FieldErrors<Key>>({});
  const [busy, setBusy] = React.useState(false);
  const idBase = React.useId();

  React.useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setSector(SectorType.BANKING);
      setVersion('1.0.0');
      setErrors({});
    }
  }, [open]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = validateWith<CreatePolicyPackRequest, Key>(
      CreatePolicyPackRequestSchema,
      { name, description: description.trim() || undefined, sector, version },
      { name: 'Enter a pack name of 2–160 characters.', version: 'Enter a version of up to 32 characters.' },
    );
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setBusy(true);
    try {
      const pack = await policiesApi.createPack(result.data);
      toast.success(`Policy pack “${pack.name}” created`);
      onCreated(pack);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors<Key>(err));
      toast.error('Policy pack was not created', { description: describeApiError(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>New policy pack</DialogTitle>
            <DialogDescription>A pack groups the SOPs and regulations that rules cite and agents are coached on.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 pb-6 sm:grid-cols-2">
            <Field id={`${idBase}-name`} label="Pack name" error={errors.name} required className="sm:col-span-2">
              {(p) => <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="AML & KYC Procedures" />}
            </Field>
            <Field id={`${idBase}-sector`} label="Sector">
              {(p) => (
                <Select {...p} value={sector} onChange={(e) => setSector(e.target.value as SectorTypeT)}>
                  {Object.values(SectorType).map((s) => (
                    <option key={s} value={s}>
                      {humanizeEnum(s)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id={`${idBase}-version`} label="Version" error={errors.version}>
              {(p) => <Input {...p} className="font-mono text-[13px]" value={version} onChange={(e) => setVersion(e.target.value)} />}
            </Field>
            <Field id={`${idBase}-desc`} label="Description" optional error={errors.description} className="sm:col-span-2">
              {(p) => <Textarea {...p} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />}
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Create pack
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
