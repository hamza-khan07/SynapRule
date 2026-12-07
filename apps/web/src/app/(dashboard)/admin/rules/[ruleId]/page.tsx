'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { History, Lock, PencilLine, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { DataSourcePill, ErrorState, PageHeader } from '@/components/admin/page';
import { RuleEditor } from '@/components/admin/rules/rule-editor';
import { useFieldSuggestions } from '@/components/admin/rules/use-field-suggestions';
import { VersionHistory } from '@/components/admin/rules/version-history';
import { SeverityBadge, StatusBadge } from '@/components/admin/status-badge';
import { useSession } from '@/components/shell/session-context';
import { Button } from '@/components/ui/button';
import { Skeleton, TabPanel, Tabs } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toaster';
import { describeApiError } from '@/lib/api-client';
import { policiesApi, rulesApi } from '@/lib/api/endpoints';
import { ruleStatus } from '@/lib/status';
import { useResource } from '@/lib/use-resource';

type DetailTab = 'history' | 'edit';

export default function RuleDetailPage() {
  const params = useParams<{ ruleId: string }>();
  const ruleId = params.ruleId;
  const router = useRouter();
  const { canAuthorRules } = useSession();
  const rule = useResource(() => rulesApi.get(ruleId), [ruleId]);
  const versions = useResource(() => rulesApi.listVersions(ruleId), [ruleId]);
  const packs = useResource(() => policiesApi.listPacks(), []);
  const fieldSuggestions = useFieldSuggestions();
  const [tab, setTab] = React.useState<DetailTab>('history');
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [editorKey, setEditorKey] = React.useState(0);

  if (rule.initialLoading) {
    return (
      <div className="space-y-6" role="status" aria-label="Loading rule">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-5 w-96" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }
  if (rule.error || !rule.data) {
    return (
      <div className="rounded-xl border bg-card shadow-panel">
        <ErrorState
          title="This rule could not be loaded"
          message={rule.error ? describeApiError(rule.error) : 'Rule not found.'}
          onRetry={() => void rule.reload()}
        />
      </div>
    );
  }

  const data = rule.data;
  const current = data.activeVersion ?? data.latestVersion;
  const packName = packs.data?.find((p) => p.id === data.policyPackId)?.name;

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title={data.name}
        meta={
          <>
            <StatusBadge status={ruleStatus(data)} />
            <DataSourcePill source="live" />
          </>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Task <code className="font-mono text-[13px] text-foreground">{data.taskType}</code>
            </span>
            {packName ? <span>Pack: {packName}</span> : null}
            <span className="inline-flex items-center gap-1.5">
              Severity <SeverityBadge severity={current.severity} />
            </span>
            {current.nonOverridable ? (
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Blocking
              </span>
            ) : null}
            <span>
              {data.activeVersion ? `Active: v${data.activeVersion.versionNumber}` : 'No active version'}
              {data.latestVersion.versionNumber !== data.activeVersion?.versionNumber ? `, latest: v${data.latestVersion.versionNumber}` : ''}
            </span>
          </span>
        }
        actions={
          canAuthorRules ? (
            <Button variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete rule
            </Button>
          ) : undefined
        }
      />

      {data.description ? <p className="-mt-2 max-w-3xl text-sm leading-6 text-foreground/80">{data.description}</p> : null}

      <Tabs
        idBase="rule-detail"
        label="Rule sections"
        value={tab}
        onValueChange={setTab}
        items={[
          { value: 'history', label: <><History className="h-3.5 w-3.5" aria-hidden="true" />Version history</>, count: versions.data?.length },
          ...(canAuthorRules
            ? [{ value: 'edit' as const, label: <><PencilLine className="h-3.5 w-3.5" aria-hidden="true" />Edit as new version</> }]
            : []),
        ]}
      />

      <TabPanel idBase="rule-detail" value="history" active={tab === 'history'}>
        <VersionHistory
          rule={data}
          versions={versions.data}
          loading={versions.loading}
          error={versions.error}
          onReload={() => void versions.reload()}
          onRuleChanged={(updated) => rule.mutate(updated)}
          canManage={canAuthorRules}
        />
      </TabPanel>

      <TabPanel idBase="rule-detail" value="edit" active={tab === 'edit'}>
        {packs.data ? (
          <RuleEditor
            key={`${data.latestVersion.id}-${editorKey}`}
            mode="version"
            rule={data}
            packs={packs.data}
            fieldSuggestions={fieldSuggestions}
            onCancel={() => {
              setEditorKey((k) => k + 1);
              setTab('history');
            }}
            onSaved={(updated) => {
              rule.mutate(updated);
              void versions.reload();
              setTab('history');
            }}
          />
        ) : (
          <Skeleton className="h-96 w-full rounded-xl" />
        )}
      </TabPanel>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        tone="danger"
        title={`Delete “${data.name}”?`}
        description="The rule and all of its versions are permanently removed and stop being enforced immediately. This cannot be undone. To pause a rule instead, roll it back or replace it with a new version."
        confirmLabel="Delete permanently"
        onConfirm={async () => {
          try {
            await rulesApi.remove(data.id);
            toast.success(`${data.name} deleted`);
            router.push('/admin/rules');
          } catch (err) {
            toast.error('Rule was not deleted', { description: describeApiError(err) });
            throw err;
          }
        }}
      />
    </section>
  );
}
