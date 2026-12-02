import { setTimeout as delay } from 'node:timers/promises';

import { formatQueryText } from '@chat-w-pdf/shared';
import {
  ApiError,
  ThinkingLevel,
  type GenerateContentResponse,
  type GoogleGenAI,
} from '@google/genai';

import {
  buildContents,
  buildSystemInstruction,
  type AnswerInput,
} from './prompt.ts';

type Gemini = Pick<GoogleGenAI, 'models'>;

export interface RequestOptions {
  /** Wait before each retry of a temporary Gemini error; one retry per entry. */
  retryDelays?: readonly number[];
  /**
   * Give up when Gemini makes no progress for this long. The SDK has no client-side
   * timeout, and an overloaded model can stall a request for many minutes.
   */
  timeoutMs?: number;
  /** Injected in tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Overload spikes ("high demand") usually pass within seconds. */
const DEFAULT_RETRY_DELAYS = [1_000, 3_000];

/** Gemini stopped responding: no answer, or no new text, within the timeout. */
export class GeminiTimeoutError extends Error {
  override name = 'GeminiTimeoutError';
}

/**
 * Aborts when the caller aborts or when Gemini makes no progress for `ms`.
 * `touch()` restarts the countdown; `wrap()` turns the resulting abort into a
 * GeminiTimeoutError, so callers can tell a stall from a disconnected client.
 */
function createWatchdog(ms: number, parent?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  const onParentAbort = () => {
    controller.abort(parent?.reason);
  };
  if (parent?.aborted) {
    onParentAbort();
  }
  parent?.addEventListener('abort', onParentAbort, { once: true });

  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ms);
  };
  touch();

  return {
    signal: controller.signal,
    touch,
    stop: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onParentAbort);
    },
    wrap: (error: unknown): unknown =>
      timedOut
        ? new GeminiTimeoutError(`Gemini did not respond within ${ms / 1000}s`)
        : error,
  };
}

/**
 * Server-side Gemini failures such as 503 "model overloaded" are temporary. Rate
 * limits (429) are not retried here: the free-tier wait is too long for a request.
 */
export function isTemporaryGeminiError(error: unknown): boolean {
  return error instanceof ApiError && [500, 503, 504].includes(error.status);
}

async function withRetry<T>(
  request: () => Promise<T>,
  {
    retryDelays = DEFAULT_RETRY_DELAYS,
    sleep = (ms, signal) => delay(ms, undefined, { signal }),
  }: RequestOptions,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      const wait = retryDelays[attempt];
      if (
        wait === undefined ||
        signal?.aborted ||
        !isTemporaryGeminiError(error)
      ) {
        throw error;
      }
      await sleep(wait, signal);
    }
  }
}

/**
 * Embeds a question for vector search. Must use the same model and dimensions as
 * the worker, which embeds the document chunks.
 */
export function createQueryEmbedder(
  ai: Gemini,
  {
    model,
    dimensions,
    timeoutMs = 10_000,
    ...retry
  }: { model: string; dimensions: number } & RequestOptions,
): (question: string) => Promise<number[]> {
  return async (question) => {
    const watchdog = createWatchdog(timeoutMs);
    let response;
    try {
      response = await withRetry(
        () =>
          ai.models.embedContent({
            model,
            contents: [{ parts: [{ text: formatQueryText(question) }] }],
            config: {
              outputDimensionality: dimensions,
              abortSignal: watchdog.signal,
            },
          }),
        retry,
        watchdog.signal,
      );
    } catch (error) {
      throw watchdog.wrap(error);
    } finally {
      watchdog.stop();
    }
    const values = response.embeddings?.[0]?.values;
    if (values?.length !== dimensions) {
      throw new Error(
        `Expected a ${dimensions}-dimensional embedding from Gemini, got ${values?.length ?? 0}`,
      );
    }
    return values;
  };
}

/**
 * Starts an answer and resolves once Gemini has accepted the request, so errors such
 * as rate limits surface before the response stream begins. Yields the answer text
 * as it is generated. Temporary errors are retried only before the stream starts,
 * never after part of the answer has been sent.
 */
export type AnswerQuestion = (
  input: AnswerInput,
  signal: AbortSignal,
) => Promise<AsyncIterable<string>>;

export function createGeminiAnswerer(
  ai: Gemini,
  { model, timeoutMs = 30_000, ...retry }: { model: string } & RequestOptions,
): AnswerQuestion {
  return async (input, signal) => {
    // Bounds the wait for the answer to start, then the gap between parts of it.
    const watchdog = createWatchdog(timeoutMs, signal);
    let stream: AsyncIterable<GenerateContentResponse>;
    try {
      stream = await withRetry(
        () =>
          ai.models.generateContentStream({
            model,
            contents: buildContents(input),
            config: {
              systemInstruction: buildSystemInstruction(
                input.chunks[0]?.documentName ?? 'document',
              ),
              // Answers are grounded in the given excerpts, so little reasoning is needed
              // and low thinking keeps the first words fast.
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              abortSignal: watchdog.signal,
            },
          }),
        retry,
        watchdog.signal,
      );
    } catch (error) {
      watchdog.stop();
      throw watchdog.wrap(error);
    }

    return (async function* () {
      try {
        watchdog.touch();
        for await (const response of stream) {
          watchdog.touch();
          const text = textOf(response);
          if (text) {
            yield text;
          }
        }
      } catch (error) {
        throw watchdog.wrap(error);
      } finally {
        watchdog.stop();
      }
    })();
  };
}

/** Reads text parts directly: `response.text` warns about thought signature parts. */
function textOf(response: GenerateContentResponse): string {
  return (response.candidates?.[0]?.content?.parts ?? [])
    .filter((part) => !part.thought && part.text)
    .map((part) => part.text)
    .join('');
}
