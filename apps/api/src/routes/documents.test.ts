import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useTestApp } from '../test-helpers.ts';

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
      filePath,
      originalName: 'Annual Report ✓.pdf',
    });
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
