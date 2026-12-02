import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { TEST_USER_ID, useTestApp } from '../test-helpers.ts';

const PDF = Buffer.from('%PDF-1.7\n%minimal test document\n%%EOF\n');

describe('POST /documents', () => {
  const ctx = useTestApp({ maxUploadBytes: 1024 });

  it('stores the PDF under a generated name and queues it for ingestion', async () => {
    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', PDF, {
        filename: 'Annual Report ✓.pdf',
        contentType: 'application/pdf',
      });

    expect(response.status).toBe(202);
    const { documentId } = response.body as { documentId: string };
    expect(response.body).toEqual({
      documentId: expect.any(String) as unknown,
      status: 'queued',
    });

    const filePath = join(ctx.uploadDir, `${documentId}.pdf`);
    expect(await readFile(filePath)).toEqual(PDF);
    expect(ctx.enqueueIngestion).toHaveBeenCalledExactlyOnceWith({
      documentId,
      userId: TEST_USER_ID,
      filePath,
      originalName: 'Annual Report ✓.pdf',
    });
  });

  it('adds the upload to its owner’s document list before queueing it', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: Date.parse('2026-12-02T10:00:00Z'),
    });
    try {
      const response = await request(ctx.app)
        .post('/documents')
        .attach('file', PDF, { filename: 'Report.pdf' });

      const { documentId } = response.body as { documentId: string };
      expect(ctx.documentIndex.add).toHaveBeenCalledExactlyOnceWith(
        TEST_USER_ID,
        {
          documentId,
          name: 'Report.pdf',
          uploadedAt: Date.parse('2026-12-02T10:00:00Z'),
        },
      );
      expect(ctx.documentIndex.add).toHaveBeenCalledBefore(
        ctx.enqueueIngestion,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects uploads when signed out, before storing anything', async () => {
    ctx.getUserId.mockReturnValue(undefined);

    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', PDF, { filename: 'doc.pdf' });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Sign in to continue.' });
    expect(await readdir(ctx.uploadDir)).toEqual([]);
    expect(ctx.enqueueIngestion).not.toHaveBeenCalled();
  });

  it('rejects a request without a file', async () => {
    const response = await request(ctx.app).post('/documents');

    expect(response.status).toBe(400);
    expect(ctx.enqueueIngestion).not.toHaveBeenCalled();
  });

  it('rejects a non-PDF even when it claims to be one', async () => {
    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', Buffer.from('not a pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });

    expect(response.status).toBe(415);
    expect(await readdir(ctx.uploadDir)).toEqual([]);
  });

  it('rejects files over the size limit', async () => {
    const tooLarge = Buffer.concat([PDF, Buffer.alloc(2048)]);

    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', tooLarge, { filename: 'big.pdf' });

    expect(response.status).toBe(413);
    expect(await readdir(ctx.uploadDir)).toEqual([]);
  });

  it('rejects a file sent under the wrong field name', async () => {
    const response = await request(ctx.app)
      .post('/documents')
      .attach('pdf', PDF, { filename: 'doc.pdf' });

    expect(response.status).toBe(400);
  });

  it('removes the stored file and hides details when queueing fails', async () => {
    ctx.enqueueIngestion.mockRejectedValue(
      new Error('connection refused: valkey:6379'),
    );

    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', PDF, { filename: 'doc.pdf' });

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'Internal server error.' });
    expect(await readdir(ctx.uploadDir)).toEqual([]);
    const added = ctx.documentIndex.add.mock.calls[0]?.[1];
    expect(ctx.documentIndex.remove).toHaveBeenCalledExactlyOnceWith(
      TEST_USER_ID,
      added?.documentId,
    );
  });

  it('neither stores nor queues the upload when the document list is unavailable', async () => {
    ctx.documentIndex.add.mockRejectedValue(new Error('valkey down'));

    const response = await request(ctx.app)
      .post('/documents')
      .attach('file', PDF, { filename: 'doc.pdf' });

    expect(response.status).toBe(500);
    expect(await readdir(ctx.uploadDir)).toEqual([]);
    expect(ctx.enqueueIngestion).not.toHaveBeenCalled();
  });
});

describe('GET /documents', () => {
  const ctx = useTestApp();
  const READY = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';
  const FAILED = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
  const GONE = '9e8d7c6b-5a49-4382-a716-1f0e2d3c4b5a';

  it('lists the user’s documents, newest first, with their status', async () => {
    ctx.documentIndex.list.mockResolvedValue([
      {
        documentId: READY,
        name: 'Report.pdf',
        uploadedAt: Date.parse('2026-12-02T10:00:00Z'),
      },
      {
        documentId: FAILED,
        name: 'scan.pdf',
        uploadedAt: Date.parse('2026-12-01T09:30:00Z'),
      },
    ]);
    ctx.getDocumentStatus.mockImplementation((documentId) =>
      Promise.resolve(
        documentId === READY
          ? { status: 'ready', chunks: 185, pages: 48, name: 'Report.pdf' }
          : { status: 'failed', error: 'No text.', name: 'scan.pdf' },
      ),
    );

    const response = await request(ctx.app).get('/documents');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      documents: [
        {
          documentId: READY,
          name: 'Report.pdf',
          uploadedAt: '2026-12-02T10:00:00.000Z',
          status: 'ready',
          chunks: 185,
          pages: 48,
        },
        {
          documentId: FAILED,
          name: 'scan.pdf',
          uploadedAt: '2026-12-01T09:30:00.000Z',
          status: 'failed',
          error: 'No text.',
        },
      ],
    });
    expect(ctx.documentIndex.list).toHaveBeenCalledWith(
      TEST_USER_ID,
      expect.any(Number),
    );
    expect(ctx.getDocumentStatus).toHaveBeenCalledWith(READY, TEST_USER_ID);
  });

  it('leaves out documents whose job and chunks are both gone', async () => {
    ctx.documentIndex.list.mockResolvedValue([
      { documentId: GONE, name: 'old.pdf', uploadedAt: 0 },
    ]);

    const response = await request(ctx.app).get('/documents');

    expect(response.body).toEqual({ documents: [] });
  });

  it('returns 401 when signed out', async () => {
    ctx.getUserId.mockReturnValue(undefined);

    const response = await request(ctx.app).get('/documents');

    expect(response.status).toBe(401);
    expect(ctx.documentIndex.list).not.toHaveBeenCalled();
  });
});

describe('GET /documents/:documentId', () => {
  const ctx = useTestApp();
  const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';

  it('returns the processing status', async () => {
    ctx.getDocumentStatus.mockResolvedValue({
      status: 'ready',
      pages: 48,
      chunks: 185,
      name: 'Report.pdf',
    });

    const response = await request(ctx.app).get(`/documents/${ID}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      documentId: ID,
      status: 'ready',
      pages: 48,
      chunks: 185,
      name: 'Report.pdf',
    });
    expect(ctx.getDocumentStatus).toHaveBeenCalledWith(ID, TEST_USER_ID);
  });

  it('returns 401 when signed out', async () => {
    ctx.getUserId.mockReturnValue(undefined);

    const response = await request(ctx.app).get(`/documents/${ID}`);

    expect(response.status).toBe(401);
    expect(ctx.getDocumentStatus).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown document', async () => {
    const response = await request(ctx.app).get(`/documents/${ID}`);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Document not found.' });
  });

  it('returns 404 without a lookup when the id is not a UUID', async () => {
    const response = await request(ctx.app).get('/documents/..%2Fetc');

    expect(response.status).toBe(404);
    expect(ctx.getDocumentStatus).not.toHaveBeenCalled();
  });
});

describe('DELETE /documents/:documentId', () => {
  const ctx = useTestApp();
  const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';

  it('deletes the job, the PDF, the list entry and the chunks', async () => {
    ctx.getDocumentStatus.mockResolvedValue({ status: 'ready', chunks: 3 });
    const filePath = join(ctx.uploadDir, `${ID}.pdf`);
    await writeFile(filePath, PDF);

    const response = await request(ctx.app).delete(`/documents/${ID}`);

    expect(response.status).toBe(204);
    expect(ctx.getDocumentStatus).toHaveBeenCalledWith(ID, TEST_USER_ID);
    expect(ctx.removeJob).toHaveBeenCalledWith(ID);
    expect(await readdir(ctx.uploadDir)).toEqual([]);
    expect(ctx.documentIndex.remove).toHaveBeenCalledWith(TEST_USER_ID, ID);
    expect(ctx.deleteChunks).toHaveBeenCalledWith(ID, TEST_USER_ID);
    // The chunks prove the document exists, so a failed delete can be retried.
    expect(ctx.deleteChunks).toHaveBeenCalledAfter(ctx.documentIndex.remove);
  });

  it('deletes a failed document', async () => {
    ctx.getDocumentStatus.mockResolvedValue({
      status: 'failed',
      error: 'No text.',
    });

    const response = await request(ctx.app).delete(`/documents/${ID}`);

    expect(response.status).toBe(204);
  });

  it.each(['queued', 'processing'] as const)(
    'refuses to delete a %s document',
    async (status) => {
      ctx.getDocumentStatus.mockResolvedValue({ status });

      const response = await request(ctx.app).delete(`/documents/${ID}`);

      expect(response.status).toBe(409);
      expect(ctx.removeJob).not.toHaveBeenCalled();
      expect(ctx.deleteChunks).not.toHaveBeenCalled();
    },
  );

  it('refuses when a worker picked the job up after the status check', async () => {
    ctx.getDocumentStatus.mockResolvedValue({ status: 'failed', error: 'x' });
    ctx.removeJob.mockResolvedValue(false);

    const response = await request(ctx.app).delete(`/documents/${ID}`);

    expect(response.status).toBe(409);
    expect(ctx.deleteChunks).not.toHaveBeenCalled();
    expect(ctx.documentIndex.remove).not.toHaveBeenCalled();
  });

  it("returns 404 for another user's or an unknown document", async () => {
    const response = await request(ctx.app).delete(`/documents/${ID}`);

    expect(response.status).toBe(404);
    expect(ctx.removeJob).not.toHaveBeenCalled();
  });

  it('returns 401 when signed out', async () => {
    ctx.getUserId.mockReturnValue(undefined);

    const response = await request(ctx.app).delete(`/documents/${ID}`);

    expect(response.status).toBe(401);
    expect(ctx.getDocumentStatus).not.toHaveBeenCalled();
  });
});
