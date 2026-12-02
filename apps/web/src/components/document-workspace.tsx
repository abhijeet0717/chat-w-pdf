'use client';

import type { DocumentStatusResponse } from '@chat-w-pdf/shared/api';
import {
  Check,
  CircleAlert,
  FileQuestion,
  FileText,
  LoaderCircle,
  Plus,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Chat } from '@/components/chat.tsx';
import { buttonStyles, Notice, SiteHeader } from '@/components/ui.tsx';
import { ApiRequestError, getDocument } from '@/lib/api.ts';

const POLL_INTERVAL = 2_000;

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'unreachable'; message: string }
  | { kind: 'loaded'; document: DocumentStatusResponse };

/** Loads a document and keeps its status current until it is ready or failed. */
function useDocument(documentId: string, attempt: number): Load {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const document = await getDocument(documentId, controller.signal);
        setLoad({ kind: 'loaded', document });
        if (document.status === 'queued' || document.status === 'processing') {
          timer = setTimeout(() => void poll(), POLL_INTERVAL);
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        setLoad(
          error instanceof ApiRequestError && error.status === 404
            ? { kind: 'missing' }
            : {
                kind: 'unreachable',
                message:
                  error instanceof ApiRequestError
                    ? error.message
                    : 'The document could not be loaded.',
              },
        );
      }
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [documentId, attempt]);

  return load;
}

export function DocumentWorkspace({ documentId }: { documentId: string }) {
  const [attempt, setAttempt] = useState(0);
  const load = useDocument(documentId, attempt);
  const document = load.kind === 'loaded' ? load.document : undefined;
  const name = document?.name ?? 'Untitled PDF';

  useEffect(() => {
    if (document) {
      window.document.title = `${name} · chat-w-pdf`;
    }
  }, [document, name]);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader
        actions={
          <Link
            href="/"
            className={buttonStyles.headerSecondary}
            aria-label="Upload a PDF"
          >
            <Plus className="size-4" aria-hidden />
            <span className="hidden sm:inline">Upload a PDF</span>
          </Link>
        }
      >
        {document && (
          <div className="flex min-w-0 flex-1 items-center gap-2.5 border-l border-line pl-4">
            <FileText
              className="size-4 shrink-0 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden
            />
            <p className="min-w-0 truncate text-sm font-medium" title={name}>
              {name}
            </p>
            <DocumentMeta document={document} />
          </div>
        )}
      </SiteHeader>

      <main className="flex flex-1 flex-col">
        <WorkspaceBody
          load={load}
          documentId={documentId}
          name={name}
          onRetry={() => {
            setAttempt((value) => value + 1);
          }}
        />
      </main>
    </div>
  );
}

function DocumentMeta({ document }: { document: DocumentStatusResponse }) {
  if (document.status !== 'ready') {
    return null;
  }
  const details = [
    document.pages !== undefined &&
      `${document.pages} ${document.pages === 1 ? 'page' : 'pages'}`,
  ].filter(Boolean);
  if (details.length === 0) {
    return null;
  }
  return (
    <span className="hidden shrink-0 text-sm text-ink-muted tabular-nums sm:inline">
      · {details.join(' · ')}
    </span>
  );
}

function WorkspaceBody({
  load,
  documentId,
  name,
  onRetry,
}: {
  load: Load;
  documentId: string;
  name: string;
  onRetry: () => void;
}) {
  const newPdf = (
    <Link href="/" className={buttonStyles.primary}>
      Upload a PDF
    </Link>
  );

  switch (load.kind) {
    case 'loading':
      return (
        <p
          role="status"
          className="flex items-center justify-center gap-2 pt-28 text-sm text-ink-muted"
        >
          <LoaderCircle
            className="size-4 motion-safe:animate-spin"
            aria-hidden
          />
          Loading document…
        </p>
      );
    case 'missing':
      return (
        <Notice
          icon={<FileQuestion className="size-5" aria-hidden />}
          title="Document not found"
          actions={newPdf}
        >
          The link may be wrong, or the document was removed.
        </Notice>
      );
    case 'unreachable':
      return (
        <Notice
          icon={<WifiOff className="size-5" aria-hidden />}
          title="Couldn’t load the document"
          actions={
            <button
              type="button"
              className={buttonStyles.primary}
              onClick={onRetry}
            >
              Try again
            </button>
          }
        >
          {load.message}
        </Notice>
      );
  }

  const { document } = load;
  switch (document.status) {
    case 'queued':
    case 'processing':
      return <Preparing status={document.status} name={name} />;
    case 'failed':
      return (
        <Notice
          tone="danger"
          icon={<CircleAlert className="size-5" aria-hidden />}
          title="This PDF couldn’t be processed"
          actions={newPdf}
        >
          {document.error}
        </Notice>
      );
    case 'ready':
      return <Chat documentId={documentId} />;
  }
}

const STEPS = [
  { id: 'uploaded', label: 'Uploaded' },
  { id: 'indexing', label: 'Reading and indexing pages' },
  { id: 'ready', label: 'Ready for questions' },
] as const;

function Preparing({
  status,
  name,
}: {
  status: 'queued' | 'processing';
  name: string;
}) {
  return (
    <section
      aria-labelledby="preparing-title"
      className="mx-auto w-full max-w-md px-4 pt-20 sm:pt-28"
    >
      <h1
        id="preparing-title"
        className="text-lg font-semibold tracking-tight text-balance"
      >
        Preparing your document
      </h1>
      <p className="mt-2 leading-7 text-pretty text-ink-muted">
        {status === 'queued'
          ? `“${name}” is waiting to be processed.`
          : `Reading “${name}” and indexing every page for search.`}{' '}
        Long documents can take a few minutes. This page updates on its own.
      </p>

      <div
        className="mt-6 h-1 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label="Processing progress"
        aria-valuetext={status === 'queued' ? 'Waiting' : 'Indexing pages'}
      >
        <div className="h-full w-2/5 rounded-full bg-mark-line motion-safe:animate-indeterminate motion-reduce:w-full motion-reduce:opacity-40" />
      </div>

      <ol className="mt-6 space-y-3 text-sm" role="status">
        {STEPS.map((step) => {
          const state =
            step.id === 'uploaded'
              ? 'done'
              : step.id === 'indexing'
                ? 'current'
                : 'pending';
          return (
            <li key={step.id} className="flex items-center gap-3">
              <span
                className={`flex size-5 items-center justify-center rounded-full ${
                  state === 'done'
                    ? 'bg-ink text-paper'
                    : state === 'current'
                      ? 'border border-ink-muted'
                      : 'border border-line-strong'
                }`}
                aria-hidden
              >
                {state === 'done' && (
                  <Check className="size-3" strokeWidth={3} />
                )}
                {state === 'current' && (
                  <LoaderCircle className="size-3 text-ink-soft motion-safe:animate-spin" />
                )}
              </span>
              <span
                className={state === 'pending' ? 'text-ink-muted' : 'text-ink'}
              >
                {step.id === 'indexing' && status === 'queued'
                  ? 'Waiting to be processed'
                  : step.label}
                <span className="sr-only">
                  {state === 'done'
                    ? ' (done)'
                    : state === 'current'
                      ? ' (in progress)'
                      : ''}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
