'use client';

import { CircleAlert, FileUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type DragEvent } from 'react';

import { ApiRequestError, uploadDocument } from '@/lib/api.ts';

type UploadState =
  | { kind: 'idle' }
  /** `progress` is the fraction sent so far, from 0 to 1. */
  | { kind: 'uploading'; name: string; progress: number }
  | { kind: 'error'; message: string };

function isPdf(file: File): boolean {
  return (
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  );
}

export function UploadPanel() {
  const router = useRouter();
  const [state, setState] = useState<UploadState>({ kind: 'idle' });
  const [dragging, setDragging] = useState(false);
  const uploading = state.kind === 'uploading';

  async function upload(file: File | undefined) {
    if (!file || uploading) {
      return;
    }
    if (!isPdf(file)) {
      setState({
        kind: 'error',
        message: `“${file.name}” isn’t a PDF. Choose a file ending in .pdf.`,
      });
      return;
    }

    setState({ kind: 'uploading', name: file.name, progress: 0 });
    try {
      const { documentId } = await uploadDocument(file, (progress) => {
        setState({ kind: 'uploading', name: file.name, progress });
      });
      router.push(`/documents/${documentId}`);
    } catch (error) {
      setState({
        kind: 'error',
        message:
          error instanceof ApiRequestError
            ? error.message
            : 'The upload failed. Try again.',
      });
    }
  }

  function onDragOver(event: DragEvent) {
    event.preventDefault();
    event.dataTransfer.dropEffect = uploading ? 'none' : 'copy';
    setDragging(!uploading);
  }

  function onDragLeave(event: DragEvent) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files[0]);
  }

  return (
    <div>
      <label
        htmlFor="pdf-file"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`flex min-h-56 flex-col items-center justify-center rounded-surface border border-dashed px-6 py-10 text-center transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${
          dragging
            ? 'border-mark-line bg-mark-soft'
            : 'border-line-strong bg-surface hover:border-ink-muted'
        } ${uploading ? 'cursor-progress' : 'cursor-pointer'}`}
      >
        <input
          id="pdf-file"
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          disabled={uploading}
          aria-describedby="pdf-file-hint"
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        {uploading ? (
          <UploadProgress name={state.name} progress={state.progress} />
        ) : (
          <>
            <span
              className={`flex size-11 items-center justify-center rounded-full transition-colors ${
                dragging ? 'bg-mark text-ink' : 'bg-tint text-ink-soft'
              }`}
              aria-hidden
            >
              <FileUp className="size-5" strokeWidth={1.75} />
            </span>
            <span className="mt-4 font-medium">
              {dragging ? 'Drop to upload' : 'Drop a PDF here'}
            </span>
            <span className="mt-1 text-sm text-ink-muted">
              or{' '}
              <span className="text-ink underline decoration-line-strong underline-offset-4">
                choose a file
              </span>
            </span>
          </>
        )}
      </label>

      {state.kind === 'error' && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-control border border-danger-line bg-danger-soft px-3 py-2.5 text-sm text-danger"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {state.message}
        </p>
      )}

      <p id="pdf-file-hint" className="mt-4 text-sm leading-6 text-ink-muted">
        Works with text-based PDFs. Scanned documents aren’t supported yet.
        Document text is processed with Google Gemini.
      </p>
    </div>
  );
}

function UploadProgress({
  name,
  progress,
}: {
  name: string;
  progress: number;
}) {
  const percent = Math.round(progress * 100);
  // Once every byte is sent, the server still stores the file and queues it.
  const label = percent < 100 ? `Uploading… ${percent}%` : 'Finishing upload…';
  // Spans only: this renders inside the drop zone's <label>.
  return (
    <span className="block w-full max-w-xs">
      <span className="block truncate font-medium" title={name}>
        {name}
      </span>
      <span
        className="mt-4 block h-1 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label="Upload progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span
          className="block h-full rounded-full bg-mark-line transition-[width] duration-200 ease-out"
          style={{ width: `${Math.max(percent, 2)}%` }}
        />
      </span>
      <span
        className="mt-2 block text-sm text-ink-muted tabular-nums"
        role="status"
      >
        {label}
      </span>
    </span>
  );
}
