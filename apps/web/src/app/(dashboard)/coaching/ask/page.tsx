'use client';

// Ask the Policy (UC-12, FR-5.6, FR-5.7, FR-5.4): POST /api/v1/coaching/ask.
// Answers are grounded in the tenant's policy clauses; out-of-scope questions are declined.

import * as React from 'react';
import { ArrowUp, CircleSlash, MessageSquareText, RotateCcw, ShieldQuestion, SquarePen } from 'lucide-react';
import { AskPolicyRequestSchema, type AskPolicyResponse } from '@synaprule/shared';
import { CitationList, ConfidenceMeter } from '@/components/coaching/citations';
import { PageHeader } from '@/components/admin/page';
import { Avatar } from '@/components/shell/dashboard-shell';
import { useSession } from '@/components/shell/session-context';
import { LogoMark } from '@/components/shell/logo';
import { Button } from '@/components/ui/button';
import { describeApiError } from '@/lib/api-client';
import { coachingApi } from '@/lib/api/endpoints';
import { contentLangProps, useLanguage, type AppLanguage } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type ChatMessage =
  | { id: string; role: 'user'; text: string; language: AppLanguage }
  | { id: string; role: 'assistant'; language: AppLanguage; status: 'pending' }
  | { id: string; role: 'assistant'; language: AppLanguage; status: 'done'; response: AskPolicyResponse }
  | { id: string; role: 'assistant'; language: AppLanguage; status: 'error'; error: string; question: string };

export default function AskPolicyPage() {
  const { user } = useSession();
  const { t, language, dir, htmlLang } = useLanguage();
  const [conversationId, setConversationId] = React.useState(() => crypto.randomUUID());
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [draft, setDraft] = React.useState('');
  const [inputError, setInputError] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const busy = messages.some((m) => m.role === 'assistant' && m.status === 'pending');

  React.useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  async function ask(question: string, retryOf?: string) {
    const parsed = AskPolicyRequestSchema.safeParse({ question, language, conversationId });
    if (!parsed.success) {
      setInputError(t('ask.validation'));
      return;
    }
    setInputError(null);
    const pendingId = crypto.randomUUID();
    setMessages((prev) => [
      ...(retryOf ? prev.filter((m) => m.id !== retryOf) : [...prev, { id: crypto.randomUUID(), role: 'user' as const, text: parsed.data.question, language }]),
      { id: pendingId, role: 'assistant', language, status: 'pending' },
    ]);
    setDraft('');
    try {
      const response = await coachingApi.ask(parsed.data);
      setMessages((prev) => prev.map((m) => (m.id === pendingId ? { id: pendingId, role: 'assistant', language, status: 'done', response } : m)));
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingId
            ? { id: pendingId, role: 'assistant', language, status: 'error', error: describeApiError(err), question: parsed.data.question }
            : m,
        ),
      );
    } finally {
      inputRef.current?.focus();
    }
  }

  function newConversation() {
    setMessages([]);
    setDraft('');
    setInputError(null);
    setConversationId(crypto.randomUUID());
    inputRef.current?.focus();
  }

  return (
    <section aria-labelledby="page-heading" className="flex min-h-[calc(100dvh-8.5rem)] flex-col gap-5" lang={htmlLang} dir={dir}>
      <PageHeader
        title={t('ask.title')}
        description={t('ask.subtitle')}
        actions={
          messages.length > 0 ? (
            <Button variant="outline" onClick={newConversation} disabled={busy}>
              <SquarePen className="h-4 w-4" aria-hidden="true" />
              {t('ask.newChat')}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-panel">
        <div ref={listRef} className="flex-1 space-y-6 overflow-y-auto px-4 py-6 sm:px-8" role="log" aria-live="polite" aria-label={t('ask.title')}>
          {messages.length === 0 ? (
            <div className="mx-auto flex max-w-xl flex-col items-center py-10 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <MessageSquareText className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-semibold">{t('ask.empty.title')}</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">{t('ask.empty.body')}</p>
              <ul className="mt-5 flex w-full flex-col gap-2">
                {(['ask.example.1', 'ask.example.2', 'ask.example.3'] as const).map((key) => (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => void ask(t(key))}
                      className="w-full rounded-lg border bg-background px-4 py-2.5 text-start text-[13px] transition-colors hover:border-primary/40 hover:bg-primary/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t(key)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            messages.map((message) =>
              message.role === 'user' ? (
                <div key={message.id} className="flex animate-fade-in justify-end gap-3">
                  <div className="max-w-[80%] rounded-2xl rounded-ee-md bg-brand-gradient px-4 py-2.5 text-[14px] leading-6 text-white shadow-glow" {...contentLangProps(message.language)}>
                    {message.text}
                  </div>
                  <span className="hidden sm:block">
                    <Avatar name={user.fullName} />
                  </span>
                </div>
              ) : (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  onFollowUp={(q) => void ask(q)}
                  onRetry={message.status === 'error' ? () => void ask(message.question, message.id) : undefined}
                  disabled={busy}
                />
              ),
            )
          )}
        </div>

        <form
          className="border-t bg-background/60 p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void ask(draft);
          }}
        >
          <div className={cn('flex items-end gap-2 rounded-xl border bg-card p-2 shadow-panel focus-within:ring-2 focus-within:ring-ring/30', inputError && 'border-danger/60')}>
            <label htmlFor="ask-input" className="visually-hidden">
              {t('ask.placeholder')}
            </label>
            <textarea
              id="ask-input"
              ref={inputRef}
              rows={1}
              value={draft}
              maxLength={2000}
              dir="auto"
              placeholder={t('ask.placeholder')}
              aria-invalid={inputError ? true : undefined}
              aria-describedby={inputError ? 'ask-error' : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                if (inputError) setInputError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!busy) void ask(draft);
                }
              }}
              className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] leading-6 placeholder:text-muted-foreground focus:outline-none"
            />
            <Button type="submit" size="icon" aria-label={t('ask.send')} disabled={busy || draft.trim().length === 0}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          {inputError ? (
            <p id="ask-error" className="mt-1.5 px-1 text-xs text-danger">
              {inputError}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}

function AssistantMessage({
  message,
  onFollowUp,
  onRetry,
  disabled,
}: {
  message: Exclude<ChatMessage, { role: 'user' }>;
  onFollowUp: (question: string) => void;
  onRetry?: () => void;
  disabled: boolean;
}) {
  const { t } = useLanguage();
  const langProps = contentLangProps(message.language);

  return (
    <div className="flex animate-fade-in gap-3">
      <span className="hidden shrink-0 sm:block" aria-hidden="true">
        <LogoMark className="h-8 w-8" />
      </span>
      <div className="min-w-0 max-w-[min(680px,90%)] flex-1 space-y-3">
        <p className="visually-hidden">{t('ask.assistant')}</p>
        {message.status === 'pending' ? (
          <div className="inline-flex items-center gap-2 rounded-2xl rounded-ss-md border bg-muted/40 px-4 py-3 text-[13px] text-muted-foreground" role="status">
            <span className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground/60" style={{ animationDelay: `${i * 150}ms` }} />
              ))}
            </span>
            {t('ask.thinking')}
          </div>
        ) : message.status === 'error' ? (
          <div className="rounded-2xl rounded-ss-md border border-danger/25 bg-danger-soft px-4 py-3 text-[13px]">
            <p className="font-medium text-danger">{t('ask.error')}</p>
            <p className="mt-0.5 text-foreground/80">{message.error}</p>
            {onRetry ? (
              <Button variant="outline" size="sm" className="mt-2" onClick={onRetry} disabled={disabled}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.retry')}
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            {message.response.declinedOutOfScope || message.response.abstained ? (
              <p className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', message.response.declinedOutOfScope ? 'bg-muted text-muted-foreground' : 'bg-warning-soft text-warning')}>
                {message.response.declinedOutOfScope ? <CircleSlash className="h-3.5 w-3.5" aria-hidden="true" /> : <ShieldQuestion className="h-3.5 w-3.5" aria-hidden="true" />}
                {message.response.declinedOutOfScope ? t('ask.declined') : t('ask.abstained')}
              </p>
            ) : null}
            <div className="whitespace-pre-line rounded-2xl rounded-ss-md border bg-muted/30 px-4 py-3 text-[14px] leading-7" {...langProps}>
              {message.response.answer}
            </div>
            <CitationList citations={message.response.citations} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <ConfidenceMeter value={message.response.confidence} />
              <span>{t(`tier.${message.response.tierUsed}`)}</span>
            </div>
            {message.response.followUpSuggestions.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{t('ask.followUps')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {message.response.followUpSuggestions.map((q, i) => (
                    <button
                      key={i}
                      type="button"
                      disabled={disabled}
                      onClick={() => onFollowUp(q)}
                      className="rounded-full border bg-background px-3 py-1 text-[12px] transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      {...langProps}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="text-[11px] leading-4 text-muted-foreground" {...langProps}>
              {message.response.advisoryNotice}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
