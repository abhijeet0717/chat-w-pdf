import { ApiError } from '@google/genai';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { GeminiTimeoutError } from '../gemini.ts';
import type { RetrievedChunk } from '../prompt.ts';
import { useTestApp } from '../test-helpers.ts';

const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';

const CHUNK: RetrievedChunk = {
  documentId: ID,
  userId: 'user_owner',
  documentName: 'Report.pdf',
  page: 3,
  chunkIndex: 7,
  text: 'Revenue grew 12% in 2025.',
  score: 0.83,
};

async function* stream(...parts: string[]) {
  for (const part of parts) {
    await Promise.resolve();
    yield part;
  }
}

/** Parses a text/event-stream body into its events. */
function events(body: string) {
  return body
    .trim()
    .split('\n\n')
    .map((block) => {
      const [eventLine = '', dataLine = ''] = block.split('\n');
      return {
        event: eventLine.replace('event: ', ''),
        data: JSON.parse(dataLine.replace('data: ', '')) as unknown,
      };
    });
}

describe('POST /documents/:documentId/chat', () => {
  const ctx = useTestApp();
  const chat = (body: object, id = ID) =>
    request(ctx.app).post(`/documents/${id}/chat`).send(body);

  it('streams the sources, then the answer, then done', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockResolvedValue(
      stream('Revenue grew ', '12% (p. 3).'),
    );

    const response = await chat({ question: '  How did revenue change? ' });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe(
      'text/event-stream; charset=utf-8',
    );
    expect(events(response.text)).toEqual([
      {
        event: 'sources',
        data: {
          sources: [
            {
              page: 3,
              chunkIndex: 7,
              score: 0.83,
              text: 'Revenue grew 12% in 2025.',
            },
          ],
        },
      },
      { event: 'delta', data: { text: 'Revenue grew ' } },
      { event: 'delta', data: { text: '12% (p. 3).' } },
      { event: 'done', data: {} },
    ]);
    expect(ctx.retrieveChunks).toHaveBeenCalledWith(
      ID,
      'user_owner',
      'How did revenue change?',
    );
  });

  it('passes earlier turns to the model for follow-up questions', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockResolvedValue(stream('It was 2025 (p. 3).'));
    const history = [
      { role: 'user', text: 'How did revenue change?' },
      { role: 'assistant', text: 'It grew 12% (p. 3).' },
    ];

    await chat({ question: 'In which year?', history });

    expect(ctx.answerQuestion).toHaveBeenCalledWith(
      { question: 'In which year?', history, chunks: [CHUNK] },
      expect.any(AbortSignal),
    );
  });

  it.each([
    ['a missing question', {}],
    ['a blank question', { question: '   ' }],
    [
      'an unknown history role',
      { question: 'Q?', history: [{ role: 'system', text: 'x' }] },
    ],
  ])('rejects %s', async (_name, body) => {
    const response = await chat(body);

    expect(response.status).toBe(400);
    expect(ctx.retrieveChunks).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON', async () => {
    const response = await request(ctx.app)
      .post(`/documents/${ID}/chat`)
      .set('Content-Type', 'application/json')
      .send('{"question":');

    expect(response.status).toBe(400);
  });

  it('returns 401 when signed out', async () => {
    ctx.getUserId.mockReturnValue(undefined);

    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(401);
    expect(ctx.retrieveChunks).not.toHaveBeenCalled();
  });

  it('returns 404 for an id that is not a UUID', async () => {
    const response = await chat({ question: 'Q?' }, 'not-a-uuid');

    expect(response.status).toBe(404);
    expect(ctx.retrieveChunks).not.toHaveBeenCalled();
  });

  it('returns 404 when the document has no stored chunks', async () => {
    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(404);
    expect(ctx.answerQuestion).not.toHaveBeenCalled();
  });

  it('returns 429 when Gemini is rate limited before the stream starts', async () => {
    ctx.retrieveChunks.mockRejectedValue(
      new ApiError({ status: 429, message: '{"error":{"code":429}}' }),
    );

    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(429);
    expect(response.body).toEqual({
      error: 'The AI service is rate limited. Try again in a minute.',
    });
  });

  it('returns 503 when Gemini stays overloaded', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockRejectedValue(
      new ApiError({
        status: 503,
        message: 'This model is currently experiencing high demand.',
      }),
    );

    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: 'The AI service is busy right now. Try again in a moment.',
    });
  });

  it('returns 504 when Gemini stops responding', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockRejectedValue(
      new GeminiTimeoutError('Gemini did not respond within 30s'),
    );

    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(504);
    expect(response.body).toEqual({
      error: 'The AI service took too long to respond. Try again in a moment.',
    });
  });

  it('hides Gemini error details from the client', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockRejectedValue(
      new ApiError({ status: 400, message: 'API key not valid: AIza…' }),
    );

    const response = await chat({ question: 'Q?' });

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      error: 'The AI service failed to respond.',
    });
  });

  it('reports a failure in the middle of the answer as an error event', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockResolvedValue(
      (async function* () {
        yield 'Revenue';
        await Promise.resolve();
        throw new Error('socket hang up');
      })(),
    );

    const response = await chat({ question: 'Q?' });

    expect(events(response.text).slice(1)).toEqual([
      { event: 'delta', data: { text: 'Revenue' } },
      { event: 'error', data: { error: 'Internal server error.' } },
    ]);
  });

  it('reports an empty answer as an error event', async () => {
    ctx.retrieveChunks.mockResolvedValue([CHUNK]);
    ctx.answerQuestion.mockResolvedValue(stream());

    const response = await chat({ question: 'Q?' });

    expect(events(response.text).at(-1)).toEqual({
      event: 'error',
      data: {
        error:
          'The AI service returned no answer. Try rephrasing the question.',
      },
    });
  });
});
