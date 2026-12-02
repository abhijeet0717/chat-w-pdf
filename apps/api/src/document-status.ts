import { ingestionJobSchema } from '@chat-w-pdf/shared';
import type { DocumentDetails, DocumentStatus } from '@chat-w-pdf/shared/api';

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
  /** Looks a user's document up among the stored chunks; undefined when it has none. */
  findStoredDocument: (
    documentId: string,
    userId: string,
  ) => Promise<StoredDocument | undefined>;
}

/**
 * Reports where a document is in the ingestion pipeline. The ingestion job (whose
 * id is the document id) is the main source. Finished jobs are eventually removed
 * from the queue, so a document without a job counts as ready if its chunks exist.
 * Returns undefined for unknown documents and for documents of other users.
 */
export function createDocumentStatusReader({
  getJob,
  findStoredDocument,
}: DocumentStatusSources): (
  documentId: string,
  userId: string,
) => Promise<DocumentDetails | undefined> {
  return async (documentId, userId) => {
    const job = await getJob(documentId);
    if (job) {
      const parsed = ingestionJobSchema.safeParse(job.data);
      // A job without a valid owner (e.g. queued before sign-in existed) is nobody's.
      if (!parsed.success || parsed.data.userId !== userId) {
        return undefined;
      }
      const status = await readJob(job);
      if (status) {
        return { ...status, name: parsed.data.originalName };
      }
    }

    const stored = await findStoredDocument(documentId, userId);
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

/** The status a job's state stands for; undefined for states that say nothing. */
async function readJob(job: StatusJob): Promise<DocumentStatus | undefined> {
  // A delayed job is waiting to retry after a failed attempt.
  switch (await job.getState()) {
    case 'waiting':
    case 'prioritized':
    case 'waiting-children':
    case 'delayed':
      return { status: 'queued' };
    case 'active':
      return { status: 'processing' };
    case 'failed':
      return {
        status: 'failed',
        error: job.failedReason ?? 'Processing failed.',
      };
    case 'completed':
      return { status: 'ready', ...readResult(job.returnvalue) };
    default:
      return undefined;
  }
}

function readResult(value: unknown): { chunks: number; pages?: number } {
  const result = (value ?? {}) as { chunks?: unknown; pages?: unknown };
  return {
    chunks: typeof result.chunks === 'number' ? result.chunks : 0,
    ...(typeof result.pages === 'number' ? { pages: result.pages } : {}),
  };
}
