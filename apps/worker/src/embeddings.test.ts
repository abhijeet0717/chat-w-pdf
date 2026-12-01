import {
  ApiError,
  type EmbedContentParameters,
  type EmbedContentResponse,
} from '@google/genai';
import { UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import {
  createEmbedder,
  formatDocumentText,
  type Clock,
} from './embeddings.ts';

/** Fake Gemini that returns one vector per Content, encoding the text length. */
function fakeGemini(dimensions: number) {
  return vi.fn((params: EmbedContentParameters) => {
    const contents = params.contents as { parts: { text: string }[] }[];
    const embeddings = contents.map(({ parts }) => ({
      values: Array.from(
        { length: dimensions },
        () => parts[0]?.text.length ?? 0,
      ),
    }));
    return Promise.resolve({ embeddings } as EmbedContentResponse);
  });
}

describe('createEmbedder', () => {
  it('sends each text as its own Content so Gemini returns one embedding per text', async () => {
    const gemini = fakeGemini(4);
    const embed = createEmbedder(gemini, {
      model: 'gemini-embedding-2',
      dimensions: 4,
    });

    const vectors = await embed(['a', 'bbb']);

    expect(gemini).toHaveBeenCalledExactlyOnceWith({
      model: 'gemini-embedding-2',
      contents: [{ parts: [{ text: 'a' }] }, { parts: [{ text: 'bbb' }] }],
      config: { outputDimensionality: 4 },
    });
    expect(vectors).toEqual([
      [1, 1, 1, 1],
      [3, 3, 3, 3],
    ]);
  });

  it('splits large inputs into batches and keeps the order', async () => {
    const gemini = fakeGemini(2);
    const embed = createEmbedder(gemini, {
      model: 'm',
      dimensions: 2,
      batchSize: 2,
    });

    const vectors = await embed(['a', 'bb', 'ccc', 'dddd', 'eeeee']);

    expect(gemini).toHaveBeenCalledTimes(3);
    expect(vectors.map((vector) => vector[0])).toEqual([1, 2, 3, 4, 5]);
  });

  it('fails when Gemini merges inputs into fewer embeddings', async () => {
    const merged = vi.fn(() =>
      Promise.resolve({
        embeddings: [{ values: [0.1, 0.2] }],
      } as EmbedContentResponse),
    );
    const embed = createEmbedder(merged, { model: 'm', dimensions: 2 });

    await expect(embed(['a', 'b'])).rejects.toThrow(
      'Expected 2 embeddings from Gemini, got 1',
    );
  });

  it('fails when the embedding size differs from the configured dimensions', async () => {
    const embed = createEmbedder(fakeGemini(3), { model: 'm', dimensions: 4 });

    await expect(embed(['a'])).rejects.toThrow(
      'Expected 4-dimensional embeddings',
    );
  });
});

describe('Gemini API errors', () => {
  const failingWith = (status: number) =>
    createEmbedder(
      () =>
        Promise.reject(
          new ApiError({
            status,
            message: JSON.stringify({
              error: { code: status, message: `Problem ${status}.` },
            }),
          }),
        ),
      // No in-place 429 retries here: this only checks how errors are classified.
      { model: 'm', dimensions: 2, maxRateLimitRetries: 0 },
    );

  it('does not retry errors that will fail again, like an invalid API key', async () => {
    const error: unknown = await failingWith(400)(['a']).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect(error).toHaveProperty(
      'message',
      'Gemini API error 400: Problem 400.',
    );
  });

  it.each([429, 500, 503])('retries status %i', async (status) => {
    const error: unknown = await failingWith(status)(['a']).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(error).toHaveProperty(
      'message',
      `Gemini API error ${status}: Problem ${status}.`,
    );
  });
});

/** A clock that advances instantly when sleeping and records every wait. */
function fakeClock() {
  let time = 0;
  const waits: number[] = [];
  const clock: Clock = {
    now: () => time,
    sleep: (ms) => {
      waits.push(ms);
      time += ms;
      return Promise.resolve();
    },
  };
  return { clock, waits, advance: (ms: number) => (time += ms) };
}

const rateLimited = (retryDelay?: string) =>
  new ApiError({
    status: 429,
    message: JSON.stringify({
      error: {
        code: 429,
        message: 'Quota exceeded.',
        details: retryDelay
          ? [
              {
                '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                retryDelay,
              },
            ]
          : [],
      },
    }),
  });

describe('rate limiting', () => {
  it('waits for the rolling minute instead of exceeding the request budget', async () => {
    const { clock, waits } = fakeClock();
    const gemini = fakeGemini(2);
    const embed = createEmbedder(gemini, {
      model: 'm',
      dimensions: 2,
      batchSize: 2,
      requestsPerMinute: 4,
      clock,
    });

    const vectors = await embed(['a', 'b', 'c', 'd', 'e', 'f']);

    expect(vectors).toHaveLength(6);
    expect(gemini).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([60_000]);
  });

  it('shares the budget between documents processed at the same time', async () => {
    const { clock, waits } = fakeClock();
    const embed = createEmbedder(fakeGemini(2), {
      model: 'm',
      dimensions: 2,
      batchSize: 2,
      requestsPerMinute: 4,
      clock,
    });

    await Promise.all([embed(['a', 'b', 'c']), embed(['d', 'e', 'f'])]);

    expect(waits.reduce((total, ms) => total + ms, 0)).toBe(60_000);
  });

  it('never builds a batch larger than the per-minute budget', async () => {
    const gemini = fakeGemini(2);
    const embed = createEmbedder(gemini, {
      model: 'm',
      dimensions: 2,
      batchSize: 50,
      requestsPerMinute: 3,
      clock: fakeClock().clock,
    });

    await embed(['a', 'b', 'c', 'd', 'e']);

    expect(
      gemini.mock.calls.map(
        ([params]) => (params.contents as unknown[]).length,
      ),
    ).toEqual([3, 2]);
  });

  it('retries only the rate-limited batch after the delay Gemini asks for', async () => {
    const { clock, waits } = fakeClock();
    const gemini = fakeGemini(2);
    const succeed = gemini.getMockImplementation()!;
    gemini
      .mockImplementationOnce(succeed)
      .mockImplementationOnce(() => Promise.reject(rateLimited('22.3s')));
    const onWait = vi.fn();
    const embed = createEmbedder(gemini, {
      model: 'm',
      dimensions: 2,
      batchSize: 1,
      clock,
      onWait,
    });

    const vectors = await embed(['a', 'bb']);

    expect(vectors.map((vector) => vector[0])).toEqual([1, 2]);
    expect(gemini).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([22_300]);
    expect(onWait).toHaveBeenCalledWith(22_300, 'Gemini rate limit reached');
  });

  it('gives up after repeated rate limits with a retryable error', async () => {
    const { clock, waits } = fakeClock();
    const gemini = vi.fn(() => Promise.reject(rateLimited()));
    const embed = createEmbedder(gemini, {
      model: 'm',
      dimensions: 2,
      maxRateLimitRetries: 2,
      clock,
    });

    const error: unknown = await embed(['a']).catch((e: unknown) => e);

    expect(gemini).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([30_000, 30_000]);
    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(error).toHaveProperty(
      'message',
      'Gemini API error 429: Quota exceeded.',
    );
  });
});

describe('formatDocumentText', () => {
  it('uses the gemini-embedding-2 document prefix', () => {
    expect(formatDocumentText('Report.pdf', 'Revenue grew.')).toBe(
      'title: Report.pdf | text: Revenue grew.',
    );
  });
});
