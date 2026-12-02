import { ingestionJobSchema } from '@chat-w-pdf/shared';
import type { DocumentDetails } from '@chat-w-pdf/shared/api';

/** The parts of a BullMQ job this module reads. */
export interface StatusJob {
  getState: () => Promise<string>;
  data: unknown;
  returnvalue: unknown;
  failedReason: string | undefined;
}

export interface StoredDocument {
  chunks: number;
  name?: string | undefined;
}

export interface DocumentStatusSources {
  getJob: (documentId: string) => Promise<StatusJob | undefined>;
  /** Looks the document up among the stored chunks; undefined when it has none. */
  findStoredDocument: (
    documentId: string,
  ) => Promise<StoredDocument | undefined>;
}

/**
 * Reports where a document is in the ingestion pipeline. The ingestion job (whose
 * id is the document id) is the main source. Finished jobs are eventually removed
 * from the queue, so a document without a job counts as ready if its chunks exist.
 * Returns undefined for unknown documents.
 */
export function createDocumentStatusReader({
  getJob,
  findStoredDocument,
}: DocumentStatusSources): (
  documentId: string,
) => Promise<DocumentDetails | undefined> {
  return async (documentId) => {
    const job = await getJob(documentId);
    const state = await job?.getState();
    const parsed = ingestionJobSchema.safeParse(job?.data);
    const name = parsed.success ? { name: parsed.data.originalName } : {};

    // A delayed job is waiting to retry after a failed attempt.
    switch (state) {
      case 'waiting':
      case 'prioritized':
      case 'waiting-children':
      case 'delayed':
        return { status: 'queued', ...name };
      case 'active':
        return { status: 'processing', ...name };
      case 'failed':
        return {
          status: 'failed',
          error: job?.failedReason ?? 'Processing failed.',
          ...name,
        };
      case 'completed':
        return { status: 'ready', ...readResult(job?.returnvalue), ...name };
    }

    const stored = await findStoredDocument(documentId);
    if (!stored) {
      return undefined;
    }
    return {
      status: 'ready',
      chunks: stored.chunks,
      ...(stored.name ? { name: stored.name } : {}),
    };
  };
}

function readResult(value: unknown): { chunks: number; pages?: number } {
  const result = (value ?? {}) as { chunks?: unknown; pages?: unknown };
  return {
    chunks: typeof result.chunks === 'number' ? result.chunks : 0,
    ...(typeof result.pages === 'number' ? { pages: result.pages } : {}),
  };
}
