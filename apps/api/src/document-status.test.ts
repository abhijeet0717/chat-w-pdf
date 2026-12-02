import { describe, expect, it, vi } from 'vitest';

import {
  createDocumentStatusReader,
  type StatusJob,
  type StoredDocument,
} from './document-status.ts';

const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';
const OWNER = 'user_owner';
const DATA = {
  documentId: ID,
  userId: OWNER,
  filePath: '/uploads/x.pdf',
  originalName: 'Report.pdf',
};

function job(state: string, fields: Partial<StatusJob> = {}): StatusJob {
  return {
    getState: () => Promise.resolve(state),
    data: DATA,
    returnvalue: undefined,
    failedReason: undefined,
    ...fields,
  };
}

function reader(found: StatusJob | undefined, stored?: StoredDocument) {
  const findStoredDocument = vi.fn(() => Promise.resolve(stored));
  const read = createDocumentStatusReader({
    getJob: () => Promise.resolve(found),
    findStoredDocument,
  });
  return { read, findStoredDocument };
}

describe('createDocumentStatusReader', () => {
  it.each([
    ['waiting', 'queued'],
    ['prioritized', 'queued'],
    ['delayed', 'queued'],
    ['active', 'processing'],
  ])('reports a %s job as %s', async (state, status) => {
    expect(await reader(job(state)).read(ID, OWNER)).toEqual({
      status,
      name: 'Report.pdf',
    });
  });

  it('reports page and chunk counts of a completed job', async () => {
    const { read } = reader(
      job('completed', { returnvalue: { pages: 48, chunks: 185 } }),
    );

    expect(await read(ID, OWNER)).toEqual({
      status: 'ready',
      pages: 48,
      chunks: 185,
      name: 'Report.pdf',
    });
  });

  it('reports why a job failed', async () => {
    const { read } = reader(
      job('failed', { failedReason: 'The PDF contains no extractable text.' }),
    );

    expect(await read(ID, OWNER)).toEqual({
      status: 'failed',
      error: 'The PDF contains no extractable text.',
      name: 'Report.pdf',
    });
  });

  it("hides another user's queued document", async () => {
    const { read, findStoredDocument } = reader(job('active'));

    expect(await read(ID, 'user_other')).toBeUndefined();
    expect(findStoredDocument).not.toHaveBeenCalled();
  });

  it('treats a job without a valid owner as not found', async () => {
    const data = { ...DATA, userId: undefined };

    expect(
      await reader(job('active', { data })).read(ID, OWNER),
    ).toBeUndefined();
  });

  it('falls back to stored chunks when the job state says nothing', async () => {
    const { read } = reader(job('unknown'), { chunks: 3, name: 'Report.pdf' });

    expect(await read(ID, OWNER)).toEqual({
      status: 'ready',
      chunks: 3,
      name: 'Report.pdf',
    });
  });

  it('falls back to stored chunks once the job has been removed from the queue', async () => {
    const { read, findStoredDocument } = reader(undefined, {
      chunks: 185,
      name: 'Report.pdf',
    });

    expect(await read(ID, OWNER)).toEqual({
      status: 'ready',
      chunks: 185,
      name: 'Report.pdf',
    });
    expect(findStoredDocument).toHaveBeenCalledWith(ID, OWNER);
  });

  it('returns undefined for unknown documents', async () => {
    expect(await reader(undefined).read(ID, OWNER)).toBeUndefined();
  });
});
