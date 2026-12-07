'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FolderPlus } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader } from '@/components/admin/page';
import { RuleEditor } from '@/components/admin/rules/rule-editor';
import { useFieldSuggestions } from '@/components/admin/rules/use-field-suggestions';
import { useSession } from '@/components/shell/session-context';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { describeApiError } from '@/lib/api-client';
import { policiesApi } from '@/lib/api/endpoints';
import { useResource } from '@/lib/use-resource';

export default function NewRulePage() {
  const router = useRouter();
  const { canAuthorRules } = useSession();
  const packs = useResource(() => policiesApi.listPacks(), []);
  const fieldSuggestions = useFieldSuggestions();

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <PageHeader
        title="Create rule"
        description="Define when a submission is flagged, which policy clauses justify it, and what the agent is told. Saved rules start as version 1."
      />
      {!canAuthorRules ? (
        <ErrorState title="You can’t author rules" message="Only tenant admins and compliance officers can create rules." />
      ) : packs.initialLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      ) : packs.error ? (
        <ErrorState message={describeApiError(packs.error)} onRetry={() => void packs.reload()} />
      ) : (packs.data ?? []).length === 0 ? (
        <div className="rounded-xl border bg-card shadow-panel">
          <EmptyState
            icon={FolderPlus}
            title="A policy pack is needed first"
            description="Rules cite clauses from a policy pack. Create a pack and upload a document on the Policies page."
            action={
              <Link href="/admin/policies" className={buttonVariants()}>
                Go to Policies
              </Link>
            }
          />
        </div>
      ) : (
        <RuleEditor
          mode="create"
          packs={packs.data ?? []}
          fieldSuggestions={fieldSuggestions}
          onCancel={() => router.push('/admin/rules')}
          onSaved={(rule) => router.push(`/admin/rules/${rule.id}`)}
        />
      )}
    </section>
  );
}
