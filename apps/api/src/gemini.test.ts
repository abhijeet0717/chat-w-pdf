import {
  ApiError,
  type EmbedContentParameters,
  type EmbedContentResponse,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type GoogleGenAI,
} from '@google/genai';
import { describe, expect, it, vi } from 'vitest';

import {
  createGeminiAnswerer,
  createQueryEmbedder,
  GeminiTimeoutError,
} from './gemini.ts';
import type { RetrievedChunk } from './prompt.ts';

function fakeAi({
  embedding = [0.6, 0.8],
  responses = [] as Partial<GenerateContentResponse>[],
} = {}) {
  const embedContent = vi.fn((_params: EmbedContentParameters) =>
    Promise.resolve({
      embeddings: [{ values: embedding }],
    } as EmbedContentResponse),
  );
  const generateContentStream = vi.fn((_params: GenerateContentParameters) =>
    Promise.resolve(
      (async function* () {
        for (const response of responses) {
          await Promise.resolve();
          yield response as GenerateContentResponse;
        }
      })(),
    ),
  );
  const ai = {
    models: { embedContent, generateContentStream },
  } as unknown as Pick<GoogleGenAI, 'models'>;
  return { ai, embedContent, generateContentStream };
}

const textResponse = (
  ...parts: { text: string; thought?: boolean }[]
): Partial<GenerateContentResponse> => ({
  candidates: [{ content: { role: 'model', parts } }],
});

describe('createQueryEmbedder', () => {
  it('embeds the question with the search query prefix', async () => {
    const { ai, embedContent } = fakeAi();
    const embed = createQueryEmbedder(ai, {
      model: 'gemini-embedding-2',
      dimensions: 2,
    });

    expect(await embed('How did revenue change?')).toEqual([0.6, 0.8]);
    expect(embedContent).toHaveBeenCalledExactlyOnceWith({
      model: 'gemini-embedding-2',
      contents: [
        {
          parts: [
            { text: 'task: search result | query: How did revenue change?' },
          ],
        },
      ],
      config: {
        outputDimensionality: 2,
        abortSignal: expect.any(AbortSignal) as unknown,
      },
    });
  });

  it('fails when the embedding size differs from the stored vectors', async () => {
    const embed = createQueryEmbedder(fakeAi().ai, {
      model: 'm',
      dimensions: 3,
    });

    await expect(embed('Q?')).rejects.toThrow(
      'Expected a 3-dimensional embedding from Gemini, got 2',
    );
  });
});

describe('createGeminiAnswerer', () => {
  const chunk: RetrievedChunk = {
    documentId: '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e',
    userId: 'user_owner',
    documentName: 'Report.pdf',
    page: 3,
    chunkIndex: 7,
    text: 'Revenue grew 12% in 2025.',
    score: 0.83,
  };

  it('streams only answer text, skipping thoughts and empty parts', async () => {
    const { ai, generateContentStream } = fakeAi({
      responses: [
        textResponse({ text: 'Thinking about revenue', thought: true }),
        textResponse({ text: 'Revenue grew ' }),
        {},
        textResponse({ text: '12% (p. 3).' }),
      ],
    });
    const answer = createGeminiAnswerer(ai, { model: 'gemini-3.8-flash' });
    const signal = new AbortController().signal;

    const parts: string[] = [];
    for await (const text of await answer(
      { question: 'Q?', history: [], chunks: [chunk] },
      signal,
    )) {
      parts.push(text);
    }

    expect(parts).toEqual(['Revenue grew ', '12% (p. 3).']);
    const params = generateContentStream.mock.calls[0]?.[0];
    expect(params?.model).toBe('gemini-3.8-flash');

    expect(params?.config?.systemInstruction).toContain('"Report.pdf"');
  });
});

describe('cancellation', () => {
  it('cancels the Gemini request when the client disconnects mid-answer', async () => {
    const { ai, generateContentStream } = fakeAi({
      responses: [textResponse({ text: 'Revenue' })],
    });
    const client = new AbortController();
    const answer = createGeminiAnswerer(ai, { model: 'm' });

    const stream = await answer(
      { question: 'Q?', history: [], chunks: [] },
      client.signal,
    );
    const requestSignal =
      generateContentStream.mock.calls[0]?.[0].config?.abortSignal;
    expect(requestSignal?.aborted).toBe(false);

    client.abort();

    expect(requestSignal?.aborted).toBe(true);
    // Finish the generator so its timer is cleared.
    for await (const _text of stream) {
      // drain
    }
  });
});

describe('temporary Gemini errors', () => {
  const overloaded = () =>
    new ApiError({ status: 503, message: 'high demand' });
  const noWait = () => {
    const waits: number[] = [];
    return {
      waits,
      sleep: (ms: number) => {
        waits.push(ms);
        return Promise.resolve();
      },
    };
  };

  it('retries an overloaded model before the answer starts', async () => {
    const { ai, generateContentStream } = fakeAi({
      responses: [textResponse({ text: 'Answer (p. 1).' })],
    });
    const succeed = generateContentStream.getMockImplementation()!;
    generateContentStream
      .mockImplementationOnce(() => Promise.reject(overloaded()))
      .mockImplementationOnce(succeed);
    const { waits, sleep } = noWait();
    const answer = createGeminiAnswerer(ai, {
      model: 'm',
      retryDelays: [1_000, 3_000],
      sleep,
    });

    const parts: string[] = [];
    for await (const text of await answer(
      { question: 'Q?', history: [], chunks: [] },
      new AbortController().signal,
    )) {
      parts.push(text);
    }

    expect(parts).toEqual(['Answer (p. 1).']);
    expect(waits).toEqual([1_000]);
  });

  it('gives up after the last retry', async () => {
    const { ai, embedContent } = fakeAi();
    embedContent.mockImplementation(() => Promise.reject(overloaded()));
    const { waits, sleep } = noWait();
    const embed = createQueryEmbedder(ai, {
      model: 'm',
      dimensions: 2,
      retryDelays: [1_000, 3_000],
      sleep,
    });

    await expect(embed('Q?')).rejects.toHaveProperty('status', 503);
    expect(embedContent).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([1_000, 3_000]);
  });

  it.each([400, 429])('does not retry status %i', async (status) => {
    const { ai, embedContent } = fakeAi();
    embedContent.mockImplementation(() =>
      Promise.reject(new ApiError({ status, message: 'error' })),
    );
    const { waits, sleep } = noWait();
    const embed = createQueryEmbedder(ai, { model: 'm', dimensions: 2, sleep });

    await expect(embed('Q?')).rejects.toHaveProperty('status', status);
    expect(embedContent).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });
});

describe('stalled Gemini requests', () => {
  /** A request that never answers, like an overloaded model, until it is aborted. */
  const hang = (params: { config?: { abortSignal?: AbortSignal } }) =>
    new Promise<never>((_resolve, reject) => {
      params.config?.abortSignal?.addEventListener('abort', () => {
        reject(new Error('This operation was aborted'));
      });
    });

  it('gives up on a question embedding that never returns', async () => {
    const { ai, embedContent } = fakeAi();
    embedContent.mockImplementation(hang);
    const embed = createQueryEmbedder(ai, {
      model: 'm',
      dimensions: 2,
      timeoutMs: 20,
    });

    await expect(embed('Q?')).rejects.toThrow(GeminiTimeoutError);
  });

  it('gives up on an answer that never starts', async () => {
    const { ai, generateContentStream } = fakeAi();
    generateContentStream.mockImplementation(hang);
    const answer = createGeminiAnswerer(ai, { model: 'm', timeoutMs: 20 });

    await expect(
      answer(
        { question: 'Q?', history: [], chunks: [] },
        new AbortController().signal,
      ),
    ).rejects.toThrow(GeminiTimeoutError);
  });

  it('gives up on an answer that stops part-way', async () => {
    const { ai, generateContentStream } = fakeAi();
    generateContentStream.mockImplementation((params) =>
      Promise.resolve(
        (async function* () {
          await Promise.resolve();
          yield textResponse({ text: 'Revenue' }) as GenerateContentResponse;
          await hang(params);
        })(),
      ),
    );
    const answer = createGeminiAnswerer(ai, { model: 'm', timeoutMs: 20 });

    const parts: string[] = [];
    const reading = (async () => {
      for await (const text of await answer(
        { question: 'Q?', history: [], chunks: [] },
        new AbortController().signal,
      )) {
        parts.push(text);
      }
    })();

    await expect(reading).rejects.toThrow(GeminiTimeoutError);
    expect(parts).toEqual(['Revenue']);
  });
});
