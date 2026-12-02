'use client';

import type { DocumentSummary } from '@chat-w-pdf/shared/api';
import {
  ChevronRight,
  CircleAlert,
  FileText,
  LoaderCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ApiRequestError, listDocuments } from '@/lib/api.ts';
import { formatRelativeTime } from '@/lib/format.ts';

const POLL_INTERVAL = 3_000;

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'loaded'; documents: DocumentSummary[] };

const inProgress = (document: DocumentSummary) =>
  document.status === 'queued' || document.status === 'processing';

/** Loads the user's documents, and keeps loading while any is being processed. */
function useDocuments(attempt: number): Load {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const { documents } = await listDocuments(controller.signal);
        setLoad({ kind: 'loaded', documents });
        if (documents.some(inProgress)) {
          timer = setTimeout(() => void poll(), POLL_INTERVAL);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          // Say what failed; only "can't reach the server" adds anything useful.
          setLoad({
            kind: 'error',
            message:
              error instanceof ApiRequestError && error.status === 0
                ? error.message
                : 'Couldn’t load your documents.',
          });
        }
      }
    }

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt]);

  return load;
}

/** The signed-in user's documents. Shows nothing until there is at least one. */
export function DocumentList() {
  const [attempt, setAttempt] = useState(0);
  const load = useDocuments(attempt);

  if (load.kind === 'loading') {
    return null;
  }
  if (load.kind === 'error') {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
        {load.message}
        <button
          type="button"
          className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
          onClick={() => {
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </button>
      </p>
    );
  }
  if (load.documents.length === 0) {
    return null;
  }

  const now = new Date();
  return (
    <section aria-labelledby="your-documents" className="animate-enter">
      <h2 id="your-documents" className="text-sm font-semibold">
        Your documents
      </h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-surface border border-line bg-surface">
        {load.documents.map((document) => (
          <li key={document.documentId}>
            <DocumentRow document={document} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DocumentRow({
  document,
  now,
}: {
  document: DocumentSummary;
  now: Date;
}) {
  const uploadedAt = new Date(document.uploadedAt);
  return (
    <Link
      href={`/documents/${document.documentId}`}
      className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-tint focus-visible:-outline-offset-2"
    >
      <StatusIcon document={document} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={document.name}>
          {document.name}
        </p>
        <p className="mt-0.5 truncate text-sm text-ink-muted">
          <StatusText document={document} />
          {' · '}
          <time
            dateTime={document.uploadedAt}
            title={uploadedAt.toLocaleString()}
          >
            {formatRelativeTime(uploadedAt, now)}
          </time>
        </p>
      </div>
      <ChevronRight
        className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </Link>
  );
}

function StatusIcon({ document }: { document: DocumentSummary }) {
  const icon = 'size-4';
  switch (document.status) {
    case 'queued':
    case 'processing':
      return (
        <LoaderCircle
          className={`${icon} shrink-0 text-ink-muted motion-safe:animate-spin`}
          aria-hidden
        />
      );
    case 'failed':
      return (
        <CircleAlert className={`${icon} shrink-0 text-danger`} aria-hidden />
      );
    case 'ready':
      return (
        <FileText
          className={`${icon} shrink-0 text-ink-muted`}
          strokeWidth={1.75}
          aria-hidden
        />
      );
  }
}

function StatusText({ document }: { document: DocumentSummary }) {
  switch (document.status) {
    case 'queued':
      return 'Waiting to be processed';
    case 'processing':
      return 'Processing';
    case 'failed':
      return <span className="text-danger">Couldn’t be processed</span>;
    case 'ready':
      return document.pages === undefined
        ? 'Ready'
        : `${document.pages} ${document.pages === 1 ? 'page' : 'pages'}`;
  }
}
