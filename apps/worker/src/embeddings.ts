import { setTimeout as delay } from 'node:timers/promises';

import {
  ApiError,
  type EmbedContentParameters,
  type EmbedContentResponse,
  type GoogleGenAI,
} from '@google/genai';
import { UnrecoverableError } from 'bullmq';

/** Embeds texts, returning one vector per text in the same order. */
export type Embedder = (texts: readonly string[]) => Promise<number[][]>;

export interface EmbedderOptions {
  model: string;
  dimensions: number;
  /** Texts per Gemini request. */
  batchSize?: number;
  /**
   * Texts embedded per rolling minute, across all documents. Gemini counts every text
   * in a batch as one request; the free tier allows 100 per minute.
   */
  requestsPerMinute?: number;
  /** How often a batch is retried after a 429 before the job fails. */
  maxRateLimitRetries?: number;
  /** Called before waiting for the rate limit, so long pauses are visible in the logs. */
  onWait?: (ms: number, reason: string) => void;
  /** Injected in tests. */
  clock?: Clock;
}

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

type EmbedContent = (
  params: EmbedContentParameters,
) => Promise<EmbedContentResponse>;

const MINUTE = 60_000;
/** Used when a 429 response does not say how long to wait. */
const DEFAULT_RETRY_DELAY = 30_000;

const realClock: Clock = { now: () => Date.now(), sleep: (ms) => delay(ms) };

/**
 * Formats a chunk for gemini-embedding-2, which takes the retrieval task as a text
 * prefix rather than a `taskType` option. Queries use a different prefix.
 */
export function formatDocumentText(title: string, text: string): string {
  return `title: ${title} | text: ${text}`;
}

export function createGeminiEmbedder(
  ai: Pick<GoogleGenAI, 'models'>,
  options: EmbedderOptions,
): Embedder {
  return createEmbedder((params) => ai.models.embedContent(params), options);
}

export function createEmbedder(
  embedContent: EmbedContent,
  {
    model,
    dimensions,
    batchSize = 50,
    requestsPerMinute = Infinity,
    maxRateLimitRetries = 5,
    onWait = () => undefined,
    clock = realClock,
  }: EmbedderOptions,
): Embedder {
  // A batch larger than the per-minute budget could never be sent.
  const size = Math.max(1, Math.min(batchSize, requestsPerMinute));
  const acquire = createRateLimiter(requestsPerMinute, clock, onWait);

  async function embedBatch(
    batch: readonly string[],
  ): Promise<EmbedContentResponse> {
    for (let retries = 0; ; retries++) {
      await acquire(batch.length);
      try {
        return await embedContent({
          model,
          // One Content per text: gemini-embedding-2 merges a plain list of strings into a single embedding.
          contents: batch.map((text) => ({ parts: [{ text }] })),
          config: { outputDimensionality: dimensions },
        });
      } catch (error) {
        // Retry just this batch, so chunks already embedded are not paid for again.
        if (
          error instanceof ApiError &&
          error.status === 429 &&
          retries < maxRateLimitRetries
        ) {
          const wait = readRetryDelay(error.message) ?? DEFAULT_RETRY_DELAY;
          onWait(wait, 'Gemini rate limit reached');
          await clock.sleep(wait);
          continue;
        }
        throw toWorkerError(error);
      }
    }
  }

  return async (texts) => {
    const vectors: number[][] = [];

    for (let offset = 0; offset < texts.length; offset += size) {
      const batch = texts.slice(offset, offset + size);
      const response = await embedBatch(batch);

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error(
          `Expected ${batch.length} embeddings from Gemini, got ${embeddings.length}`,
        );
      }
      for (const { values } of embeddings) {
        if (values?.length !== dimensions) {
          throw new Error(
            `Expected ${dimensions}-dimensional embeddings from Gemini, got ${values?.length ?? 0}`,
          );
        }
        vectors.push(values);
      }
    }

    return vectors;
  };
}

/**
 * Sliding-window limiter: `acquire(n)` resolves once n more requests fit into the last
 * minute. Callers are served in order, so concurrent documents share the budget fairly.
 */
function createRateLimiter(
  perMinute: number,
  clock: Clock,
  onWait: (ms: number, reason: string) => void,
): (count: number) => Promise<void> {
  const sent: { at: number; count: number }[] = [];
  let queue = Promise.resolve();

  return (count) => {
    const turn = queue.then(async () => {
      for (;;) {
        const windowStart = clock.now() - MINUTE;
        while (sent[0] && sent[0].at <= windowStart) {
          sent.shift();
        }
        const used = sent.reduce((total, entry) => total + entry.count, 0);
        if (used + count <= perMinute) {
          sent.push({ at: clock.now(), count });
          return;
        }
        const wait = (sent[0]?.at ?? clock.now()) + MINUTE - clock.now();
        onWait(wait, `pacing to ${perMinute} embedding requests per minute`);
        await clock.sleep(wait);
      }
    });
    queue = turn.catch(() => undefined);
    return turn;
  };
}

/**
 * Rate limits (429) and server errors (5xx) are worth retrying. Any other Gemini error,
 * such as an invalid API key or unknown model, fails the same way every time.
 */
function toWorkerError(error: unknown): Error {
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error : new Error(String(error));
  }
  const message = `Gemini API error ${error.status}: ${readGeminiError(error.message)?.message ?? error.message}`;
  const retryable = error.status === 429 || error.status >= 500;
  return retryable
    ? new Error(message, { cause: error })
    : new UnrecoverableError(message);
}

interface GeminiErrorBody {
  message?: string;
  details?: { '@type'?: string; retryDelay?: string }[];
}

/** ApiError messages carry the raw JSON response body. */
function readGeminiError(raw: string): GeminiErrorBody | undefined {
  try {
    return (JSON.parse(raw) as { error?: GeminiErrorBody }).error;
  } catch {
    return undefined;
  }
}

/** Reads the delay Gemini asks for in a 429 response, e.g. RetryInfo "22s" → 22000 ms. */
function readRetryDelay(raw: string): number | undefined {
  const retryInfo = readGeminiError(raw)?.details?.find((detail) =>
    detail['@type']?.endsWith('RetryInfo'),
  );
  const seconds = Number.parseFloat(retryInfo?.retryDelay ?? '');
  return Number.isFinite(seconds) ? Math.ceil(seconds * 1000) : undefined;
}
