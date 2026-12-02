import { randomUUID } from 'node:crypto';

import { formatDocumentText, ingestionJobSchema } from '@chat-w-pdf/shared';
import { UnrecoverableError } from 'bullmq';

import { chunkPages } from './chunk.ts';
import type { Embedder } from './embeddings.ts';
import type { VectorStore } from './vector-store.ts';

export interface IngestDeps {
  /** Reads an uploaded PDF; undefined when it doesn't exist. */
  readPdf: (documentId: string) => Promise<Uint8Array | undefined>;
  extractPages: (data: Uint8Array) => Promise<string[]>;
  embed: Embedder;
  store: VectorStore;
}

export interface IngestResult {
  pages: number;
  chunks: number;
}

/**
 * Turns a stored PDF into searchable chunks: extract text, chunk, embed, store.
 * Throws `UnrecoverableError` for problems a retry cannot fix, so BullMQ fails the
 * job immediately; any other error is retried.
 */
export async function ingestDocument(
  data: unknown,
  deps: IngestDeps,
): Promise<IngestResult> {
  const parsed = ingestionJobSchema.safeParse(data);
  if (!parsed.success) {
    throw new UnrecoverableError('Invalid ingestion job data');
  }
  const job = parsed.data;

  // Storage errors (network, timeouts) are thrown as they are, so the job is retried.
  const bytes = await deps.readPdf(job.documentId);
  if (!bytes) {
    throw new UnrecoverableError('Uploaded file no longer exists');
  }

  let pages: string[];
  try {
    pages = await deps.extractPages(bytes);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new UnrecoverableError(`Could not read the PDF: ${reason}`);
  }

  const chunks = chunkPages(pages);
  if (chunks.length === 0) {
    throw new UnrecoverableError(
      'The PDF contains no extractable text. Scanned PDFs are not supported yet.',
    );
  }

  const vectors = await deps.embed(
    chunks.map((chunk) => formatDocumentText(job.originalName, chunk.text)),
  );

  await deps.store.replaceDocument(
    job.documentId,
    chunks.map((chunk, i) => ({
      id: randomUUID(),
      vector: vectors[i] ?? [],
      payload: {
        documentId: job.documentId,
        userId: job.userId,
        documentName: job.originalName,
        page: chunk.page,
        chunkIndex: chunk.index,
        text: chunk.text,
      },
    })),
  );

  return { pages: pages.length, chunks: chunks.length };
}
