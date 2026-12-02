export type DocumentStatus =
  | { status: 'queued' }
  | { status: 'processing' }
  | { status: 'ready'; chunks: number; pages?: number }
  | { status: 'failed'; error: string };

/** The parts of a BullMQ job this module reads. */
export interface StatusJob {
  getState: () => Promise<string>;
  returnvalue: unknown;
  failedReason: string | undefined;
}

export interface DocumentStatusSources {
  getJob: (documentId: string) => Promise<StatusJob | undefined>;
  countChunks: (documentId: string) => Promise<number>;
}

/**
 * Reports where a document is in the ingestion pipeline. The ingestion job (whose
 * id is the document id) is the main source. Finished jobs are eventually removed
 * from the queue, so a document without a job counts as ready if its chunks exist.
 * Returns undefined for unknown documents.
 */
export function createDocumentStatusReader({
  getJob,
  countChunks,
}: DocumentStatusSources): (
  documentId: string,
) => Promise<DocumentStatus | undefined> {
  return async (documentId) => {
    const job = await getJob(documentId);
    const state = await job?.getState();

    // A delayed job is waiting to retry after a failed attempt.
    switch (state) {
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
          error: job?.failedReason ?? 'Processing failed.',
        };
      case 'completed':
        return { status: 'ready', ...readResult(job?.returnvalue) };
    }

    const chunks = await countChunks(documentId);
    return chunks > 0 ? { status: 'ready', chunks } : undefined;
  };
}

function readResult(value: unknown): { chunks: number; pages?: number } {
  const result = (value ?? {}) as { chunks?: unknown; pages?: unknown };
  return {
    chunks: typeof result.chunks === 'number' ? result.chunks : 0,
    ...(typeof result.pages === 'number' ? { pages: result.pages } : {}),
  };
}
