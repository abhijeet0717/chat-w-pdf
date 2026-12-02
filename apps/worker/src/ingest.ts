import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

import { formatDocumentText, ingestionJobSchema } from '@chat-w-pdf/shared';
import { UnrecoverableError } from 'bullmq';

import { chunkPages } from './chunk.ts';
import type { Embedder } from './embeddings.ts';
import type { VectorStore } from './vector-store.ts';

export interface IngestDeps {
  uploadDir: string;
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

  const filePath = resolve(job.filePath);
  if (!isInside(deps.uploadDir, filePath)) {
    throw new UnrecoverableError('Refusing to read a file outside UPLOAD_DIR');
  }

  let bytes: Buffer;
  try {
    bytes = await readFile(filePath);
  } catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      throw new UnrecoverableError('Uploaded file no longer exists');
    }
    throw error;
  }

  let pages: string[];
  try {
    pages = await deps.extractPages(new Uint8Array(bytes));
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

function isInside(directory: string, filePath: string): boolean {
  const path = relative(resolve(directory), filePath);
  return path !== '' && !path.startsWith('..') && !isAbsolute(path);
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
