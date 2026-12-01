import {
  geminiEnv,
  qdrantEnv,
  storageEnv,
  valkeyEnv,
} from '@chat-w-pdf/shared';
import { z } from 'zod';

export const workerEnv = z.object({
  ...geminiEnv.shape,
  ...valkeyEnv.shape,
  ...qdrantEnv.shape,
  ...storageEnv.shape,
  /** Documents processed in parallel. Keep low on Gemini's free tier to avoid rate limits. */
  /** Gemini counts each embedded chunk as one request. The free tier allows 100 per minute. */
  GEMINI_EMBEDDING_REQUESTS_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .default(100),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
});

export type WorkerEnv = z.output<typeof workerEnv>;
