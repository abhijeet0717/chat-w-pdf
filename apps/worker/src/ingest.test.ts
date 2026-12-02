import { UnrecoverableError } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Embedder } from './embeddings.ts';
import { ingestDocument, type IngestDeps } from './ingest.ts';
import { extractPages } from './pdf.ts';
import { makePdf } from './test-helpers.ts';
import type { VectorStore } from './vector-store.ts';

const documentId = '7f9c2b1e-4a3d-4c8e-9b6f-1d2e3f4a5b6c';
const userId = 'user_owner';
const job = { documentId, userId, originalName: 'Handbook.pdf' };

describe('ingestDocument', () => {
  /** Stands in for object storage. */
  let pdfs: Map<string, Uint8Array>;
  let deps: IngestDeps & {
    embed: ReturnType<typeof vi.fn<Embedder>>;
    store: {
      replaceDocument: ReturnType<typeof vi.fn<VectorStore['replaceDocument']>>;
    };
  };

  beforeEach(() => {
    pdfs = new Map();
    deps = {
      readPdf: (id) => Promise.resolve(pdfs.get(id)),
      extractPages,
      embed: vi.fn<Embedder>((texts) =>
        Promise.resolve(texts.map(() => [0.1, 0.2])),
      ),
      store: {
        replaceDocument: vi.fn<VectorStore['replaceDocument']>(() =>
          Promise.resolve(),
        ),
      },
    };
  });

  function storePdf(pages: string[]) {
    pdfs.set(documentId, makePdf(pages));
  }

  it('extracts, chunks, embeds and stores a document with page numbers', async () => {
    storePdf(['Welcome to the handbook.', '', 'Holidays are listed here.']);

    const result = await ingestDocument(job, deps);

    expect(result).toEqual({ pages: 3, chunks: 2 });
    expect(deps.embed).toHaveBeenCalledExactlyOnceWith([
      'title: Handbook.pdf | text: Welcome to the handbook.',
      'title: Handbook.pdf | text: Holidays are listed here.',
    ]);
    const [storedId, points] = deps.store.replaceDocument.mock.calls[0] ?? [];
    expect(storedId).toBe(documentId);
    expect(points?.map((point) => point.payload)).toEqual([
      {
        documentId,
        userId,
        documentName: 'Handbook.pdf',
        page: 1,
        chunkIndex: 0,
        text: 'Welcome to the handbook.',
      },
      {
        documentId,
        userId,
        documentName: 'Handbook.pdf',
        page: 3,
        chunkIndex: 1,
        text: 'Holidays are listed here.',
      },
    ]);
    expect(points?.every((point) => point.vector.length === 2)).toBe(true);
  });

  it('fails without retrying when the job data is invalid', async () => {
    await expect(
      ingestDocument({ documentId: 'nope' }, deps),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('fails without retrying when the file is missing', async () => {
    await expect(ingestDocument(job, deps)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('lets storage errors through so BullMQ retries them', async () => {
    deps.readPdf = () => Promise.reject(new Error('connect ETIMEDOUT'));

    const error: unknown = await ingestDocument(job, deps).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
  });

  it('fails without retrying when the PDF has no text', async () => {
    storePdf(['', '']);

    await expect(ingestDocument(job, deps)).rejects.toThrow(
      'no extractable text',
    );
    expect(deps.embed).not.toHaveBeenCalled();
  });

  it('fails without retrying when the file is not a readable PDF', async () => {
    pdfs.set(documentId, new TextEncoder().encode('%PDF-1.4 but corrupt'));

    await expect(ingestDocument(job, deps)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('lets embedding errors through so BullMQ retries them', async () => {
    storePdf(['Some text.']);
    deps.embed.mockRejectedValue(new Error('429 Too Many Requests'));

    const error: unknown = await ingestDocument(job, deps).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(deps.store.replaceDocument).not.toHaveBeenCalled();
  });
});
