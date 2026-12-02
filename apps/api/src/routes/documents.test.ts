import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import request from 'supertest';
import { describe, expect, it } from 'vitest';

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
