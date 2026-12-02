import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { UnrecoverableError } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Embedder } from './embeddings.ts';
import { ingestDocument, type IngestDeps } from './ingest.ts';
import { extractPages } from './pdf.ts';
import { makePdf } from './test-helpers.ts';
import type { VectorStore } from './vector-store.ts';

const documentId = '7f9c2b1e-4a3d-4c8e-9b6f-1d2e3f4a5b6c';
const userId = 'user_owner';

describe('ingestDocument', () => {
  let uploadDir: string;
  let deps: IngestDeps & {
    embed: ReturnType<typeof vi.fn<Embedder>>;
    store: {
      replaceDocument: ReturnType<typeof vi.fn<VectorStore['replaceDocument']>>;
    };
  };

  beforeEach(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'chat-w-pdf-worker-'));
    deps = {
      uploadDir,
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

  afterEach(async () => {
    await rm(uploadDir, { recursive: true, force: true });
  });

  async function storePdf(pages: string[]) {
    const filePath = join(uploadDir, `${documentId}.pdf`);
    await writeFile(filePath, makePdf(pages));
    return { documentId, userId, filePath, originalName: 'Handbook.pdf' };
  }

  it('extracts, chunks, embeds and stores a document with page numbers', async () => {
    const job = await storePdf([
      'Welcome to the handbook.',
      '',
      'Holidays are listed here.',
    ]);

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

  it('refuses to read files outside UPLOAD_DIR', async () => {
    const job = {
      documentId,
      userId,
      filePath: '/etc/passwd',
      originalName: 'x.pdf',
    };

    await expect(ingestDocument(job, deps)).rejects.toThrow(
      'outside UPLOAD_DIR',
    );
  });

  it('fails without retrying when the file is missing', async () => {
    const job = {
      documentId,
      userId,
      filePath: join(uploadDir, 'gone.pdf'),
      originalName: 'x.pdf',
    };

    await expect(ingestDocument(job, deps)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('fails without retrying when the PDF has no text', async () => {
    const job = await storePdf(['', '']);

    await expect(ingestDocument(job, deps)).rejects.toThrow(
      'no extractable text',
    );
    expect(deps.embed).not.toHaveBeenCalled();
  });

  it('fails without retrying when the file is not a readable PDF', async () => {
    const filePath = join(uploadDir, `${documentId}.pdf`);
    await writeFile(filePath, '%PDF-1.4 but corrupt');

    await expect(
      ingestDocument(
        { documentId, userId, filePath, originalName: 'x.pdf' },
        deps,
      ),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('lets embedding errors through so BullMQ retries them', async () => {
    const job = await storePdf(['Some text.']);
    deps.embed.mockRejectedValue(new Error('429 Too Many Requests'));

    const error: unknown = await ingestDocument(job, deps).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(deps.store.replaceDocument).not.toHaveBeenCalled();
  });
});
