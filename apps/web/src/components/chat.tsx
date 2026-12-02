'use client';

import type { ChatSource, ChatTurn } from '@chat-w-pdf/shared/api';
import { CircleAlert, LoaderCircle, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { AnswerText, Sources } from '@/components/answer.tsx';
import { Composer } from '@/components/composer.tsx';
import { ApiRequestError, askQuestion } from '@/lib/api.ts';

interface Exchange {
  id: number;
  question: string;
  answer: string;
  sources: ChatSource[];
  status: 'searching' | 'writing' | 'done' | 'stopped' | 'error';
  error?: string;
  /** Page whose excerpt is shown under the answer. */
  openPage?: number;
}

const SUGGESTIONS = [
  'Summarize this document',
  'What are the main findings?',
  'List the key numbers and dates',
];

/** The API accepts up to 20 earlier messages: the last 10 exchanges. */
const HISTORY_LIMIT = 20;

function historyOf(exchanges: readonly Exchange[]): ChatTurn[] {
  return exchanges
    .filter((exchange) => exchange.status === 'done' && exchange.answer)
    .flatMap((exchange): ChatTurn[] => [
      { role: 'user', text: exchange.question },
      { role: 'assistant', text: exchange.answer },
    ])
    .slice(-HISTORY_LIMIT);
}

/** True when the page is scrolled to (or near) the bottom. */
function nearBottom(): boolean {
  return (
    window.innerHeight + window.scrollY >=
    document.documentElement.scrollHeight - 160
  );
}

export function Chat({ documentId }: { documentId: string }) {
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const controller = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const followOutput = useRef(true);
  const busy = exchanges.some(
    (exchange) =>
      exchange.status === 'searching' || exchange.status === 'writing',
  );

  // Cancel a running answer when leaving the page.
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );

  // Keep the newest text in view while it streams, unless the reader scrolled up.
  useEffect(() => {
    const onScroll = () => {
      followOutput.current = nearBottom();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  const lastAnswerLength = exchanges.at(-1)?.answer.length ?? 0;
  useEffect(() => {
    if (followOutput.current) {
      window.scrollTo({ top: document.documentElement.scrollHeight });
    }
  }, [exchanges.length, lastAnswerLength]);

  function update(
    id: number,
    change: (exchange: Exchange) => Partial<Exchange>,
  ) {
    setExchanges((current) =>
      current.map((exchange) =>
        exchange.id === id ? { ...exchange, ...change(exchange) } : exchange,
      ),
    );
  }

  async function ask(question: string, previous: readonly Exchange[]) {
    const id = nextId.current++;
    const abort = new AbortController();
    controller.current = abort;
    followOutput.current = true;
    setAnnouncement('');
    setExchanges([
      ...previous,
      { id, question, answer: '', sources: [], status: 'searching' },
    ]);

    try {
      const events = askQuestion(
        documentId,
        { question, history: historyOf(previous) },
        abort.signal,
      );
      for await (const { event, data } of events) {
        switch (event) {
          case 'sources':
            update(id, () => ({ sources: data.sources, status: 'writing' }));
            break;
          case 'delta':
            update(id, (exchange) => ({ answer: exchange.answer + data.text }));
            break;
          case 'done':
            update(id, () => ({ status: 'done' }));
            setAnnouncement('Answer ready.');
            break;
          case 'error':
            update(id, () => ({ status: 'error', error: data.error }));
            break;
        }
      }
    } catch (error) {
      if (abort.signal.aborted) {
        update(id, () => ({ status: 'stopped' }));
      } else {
        update(id, () => ({
          status: 'error',
          error:
            error instanceof ApiRequestError
              ? error.message
              : 'Something went wrong. Try again.',
        }));
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null;
      }
    }
  }

  function send(question: string) {
    if (!busy) {
      void ask(question, exchanges);
    }
  }

  function retry(id: number) {
    const failed = exchanges.find((exchange) => exchange.id === id);
    if (failed && !busy) {
      void ask(
        failed.question,
        exchanges.filter((exchange) => exchange.id !== id),
      );
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 sm:px-6">
      <div className="flex-1">
        {exchanges.length === 0 ? (
          <EmptyState onAsk={send} />
        ) : (
          <ol className="space-y-10 pt-8 pb-10" aria-label="Conversation">
            {exchanges.map((exchange) => (
              <li key={exchange.id} className="space-y-5">
                <ExchangeView
                  exchange={exchange}
                  canRetry={!busy}
                  onRetry={() => {
                    retry(exchange.id);
                  }}
                  onOpenPage={(page) => {
                    update(exchange.id, () => ({ openPage: page }));
                  }}
                />
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="sticky bottom-0 bg-linear-to-t from-paper from-70% to-paper/0 pt-6 pb-4">
        <Composer
          busy={busy}
          onSend={send}
          onStop={() => controller.current?.abort()}
        />
        <p className="mt-2 text-center text-xs text-ink-muted">
          Answers can be wrong. Check the cited pages.
        </p>
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </div>
  );
}

function EmptyState({ onAsk }: { onAsk: (question: string) => void }) {
  return (
    <section className="pt-16 pb-10 sm:pt-24" aria-labelledby="empty-title">
      <h1
        id="empty-title"
        className="text-xl font-semibold tracking-tight text-balance"
      >
        What would you like to know?
      </h1>
      <p className="mt-2 leading-7 text-pretty text-ink-muted">
        Answers come only from this document, with the pages they’re based on.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => {
              onAsk(suggestion);
            }}
            className="rounded-control border border-line bg-surface px-3 py-2 text-left text-sm text-ink-soft transition-[border-color,color,transform] duration-100 hover:border-line-strong hover:text-ink active:scale-[0.97]"
          >
            {suggestion}
          </button>
        ))}
      </div>
    </section>
  );
}

function ExchangeView({
  exchange,
  canRetry,
  onRetry,
  onOpenPage,
}: {
  exchange: Exchange;
  canRetry: boolean;
  onRetry: () => void;
  onOpenPage: (page: number | undefined) => void;
}) {
  const { status, answer, sources } = exchange;
  const streaming = status === 'searching' || status === 'writing';

  return (
    <>
      <div className="flex justify-end">
        <p className="max-w-[85%] animate-enter rounded-surface bg-tint px-4 py-2.5 leading-7 whitespace-pre-wrap motion-reduce:animate-none">
          {exchange.question}
        </p>
      </div>

      <article aria-busy={streaming} aria-label="Answer">
        {answer ? (
          <AnswerText text={answer} sources={sources} onOpenPage={onOpenPage} />
        ) : (
          streaming && (
            <p className="flex items-center gap-2 text-sm text-ink-muted">
              <LoaderCircle
                className="size-4 motion-safe:animate-spin"
                aria-hidden
              />
              {status === 'searching'
                ? 'Searching the document…'
                : 'Writing the answer…'}
            </p>
          )
        )}

        {status === 'stopped' && (
          <p className="mt-2 text-sm text-ink-muted">
            {answer ? 'Stopped.' : 'Stopped before an answer was written.'}
          </p>
        )}

        {status === 'error' && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-danger-line bg-danger-soft px-3 py-2.5 text-sm text-danger"
          >
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{exchange.error}</span>
            <button
              type="button"
              onClick={onRetry}
              disabled={!canRetry}
              className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 font-medium text-ink hover:bg-surface disabled:opacity-40"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              Retry
            </button>
          </div>
        )}

        {sources.length > 0 && status !== 'searching' && (
          <Sources
            sources={sources}
            openPage={exchange.openPage}
            onOpenPage={onOpenPage}
          />
        )}
      </article>
    </>
  );
}
