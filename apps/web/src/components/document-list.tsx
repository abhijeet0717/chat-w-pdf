'use client';

import type { DocumentSummary } from '@chat-w-pdf/shared/api';
import { CircleAlert, FileText, LoaderCircle, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { buttonStyles } from '@/components/ui.tsx';
import { ApiRequestError, deleteDocument, listDocuments } from '@/lib/api.ts';
import { formatRelativeTime } from '@/lib/format.ts';

const POLL_INTERVAL = 3_000;

type Load =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'loaded'; documents: DocumentSummary[] };

const inProgress = (document: DocumentSummary) =>
  document.status === 'queued' || document.status === 'processing';

/** Loads the user's documents, and keeps loading while any is being processed. */
function useDocuments(attempt: number) {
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

  function remove(documentId: string) {
    setLoad((current) =>
      current.kind === 'loaded'
        ? {
            kind: 'loaded',
            documents: current.documents.filter(
              (document) => document.documentId !== documentId,
            ),
          }
        : current,
    );
  }

  return { load, remove };
}

/** The signed-in user's documents. Shows nothing until there is at least one. */
export function DocumentList() {
  const [attempt, setAttempt] = useState(0);
  const { load, remove } = useDocuments(attempt);
  const [announcement, setAnnouncement] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <>
      {/* Stays mounted, so the announcement survives deleting the last document. */}
      <p className="sr-only" role="status">
        {announcement}
      </p>
      {load.kind === 'error' && (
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
      )}
      {load.kind === 'loaded' && load.documents.length > 0 && (
        <section aria-labelledby="your-documents" className="animate-enter">
          <h2
            ref={heading}
            id="your-documents"
            tabIndex={-1}
            className="text-sm font-semibold outline-none"
          >
            Your documents
          </h2>
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-surface border border-line bg-surface">
            {load.documents.map((document) => (
              <li key={document.documentId}>
                <DocumentRow
                  document={document}
                  now={new Date()}
                  onDeleted={() => {
                    remove(document.documentId);
                    setAnnouncement(`Deleted “${document.name}”.`);
                    // The focused row is gone; keep the reader's place in the list.
                    heading.current?.focus();
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

type RowState =
  | { kind: 'idle' }
  | { kind: 'confirming' }
  | { kind: 'deleting' }
  | { kind: 'error'; message: string };

function DocumentRow({
  document,
  now,
  onDeleted,
}: {
  document: DocumentSummary;
  now: Date;
  onDeleted: () => void;
}) {
  const [state, setState] = useState<RowState>({ kind: 'idle' });
  const deleteButton = useRef<HTMLButtonElement>(null);
  const confirming = state.kind !== 'idle';
  const wasConfirming = useRef(false);

  // After "Cancel", put focus back on the delete button that opened the question.
  useEffect(() => {
    if (!confirming && wasConfirming.current) {
      deleteButton.current?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  async function confirmDelete() {
    setState({ kind: 'deleting' });
    try {
      await deleteDocument(document.documentId);
      onDeleted();
    } catch (error) {
      const status = error instanceof ApiRequestError ? error.status : -1;
      if (status === 404) {
        // Already gone, e.g. deleted in another tab.
        onDeleted();
        return;
      }
      // Still processing (409) and unreachable (0) have messages worth showing.
      setState({
        kind: 'error',
        message:
          error instanceof ApiRequestError && (status === 409 || status === 0)
            ? error.message
            : 'Couldn’t delete it. Try again.',
      });
    }
  }

  if (confirming) {
    const deleting = state.kind === 'deleting';
    return (
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-danger-soft px-4 py-3"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !deleting) {
            setState({ kind: 'idle' });
          }
        }}
      >
        <div className="min-w-0 flex-1 basis-56">
          <p className="truncate text-sm font-medium" title={document.name}>
            Delete “{document.name}”?
          </p>
          <p
            className={`mt-0.5 text-sm ${state.kind === 'error' ? 'text-danger' : 'text-ink-muted'}`}
            role={state.kind === 'error' ? 'alert' : undefined}
          >
            {state.kind === 'error'
              ? state.message
              : 'The PDF and everything stored for it are removed. This can’t be undone.'}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            className={buttonStyles.secondarySmall}
            disabled={deleting}
            // Focus moves into the question the delete button opened.
            autoFocus
            onClick={() => {
              setState({ kind: 'idle' });
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className={buttonStyles.dangerSmall}
            disabled={deleting}
            onClick={() => void confirmDelete()}
          >
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    );
  }

  const uploadedAt = new Date(document.uploadedAt);
  return (
    <div className="flex items-center transition-colors hover:bg-tint">
      <Link
        href={`/documents/${document.documentId}`}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-2 pl-4 focus-visible:-outline-offset-2"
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
      </Link>
      {/* The API refuses while processing, so only finished documents offer it. */}
      {!inProgress(document) && (
        <button
          ref={deleteButton}
          type="button"
          className="mr-2 flex size-9 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:-outline-offset-2"
          aria-label={`Delete “${document.name}”`}
          onClick={() => {
            setState({ kind: 'confirming' });
          }}
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      )}
    </div>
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
