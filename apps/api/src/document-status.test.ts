import { describe, expect, it, vi } from 'vitest';

import {
  createDocumentStatusReader,
  type StatusJob,
} from './document-status.ts';

const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';

function job(state: string, fields: Partial<StatusJob> = {}): StatusJob {
  return {
    getState: () => Promise.resolve(state),
    returnvalue: undefined,
    failedReason: undefined,
    ...fields,
  };
}

function reader(found: StatusJob | undefined, chunks = 0) {
  const countChunks = vi.fn(() => Promise.resolve(chunks));
  const read = createDocumentStatusReader({
    getJob: () => Promise.resolve(found),
    countChunks,
  });
  return { read, countChunks };
}

describe('createDocumentStatusReader', () => {
  it.each([
    ['waiting', 'queued'],
    ['prioritized', 'queued'],
    ['delayed', 'queued'],
    ['active', 'processing'],
  ])('reports a %s job as %s', async (state, status) => {
    expect(await reader(job(state)).read(ID)).toEqual({ status });
  });

  it('reports page and chunk counts of a completed job', async () => {
    const { read } = reader(
      job('completed', { returnvalue: { pages: 48, chunks: 185 } }),
    );

    expect(await read(ID)).toEqual({ status: 'ready', pages: 48, chunks: 185 });
  });

  it('reports why a job failed', async () => {
    const { read } = reader(
      job('failed', { failedReason: 'The PDF contains no extractable text.' }),
    );

    expect(await read(ID)).toEqual({
      status: 'failed',
      error: 'The PDF contains no extractable text.',
    });
  });

  it('falls back to stored chunks once the job has been removed from the queue', async () => {
    const { read, countChunks } = reader(undefined, 185);

    expect(await read(ID)).toEqual({ status: 'ready', chunks: 185 });
    expect(countChunks).toHaveBeenCalledWith(ID);
  });

  it('returns undefined for unknown documents', async () => {
    expect(await reader(undefined, 0).read(ID)).toBeUndefined();
  });
});
