import {
  createPdfStore,
  EnvValidationError,
  INGESTION_QUEUE,
  loadEnv,
  type IngestionJob,
} from '@chat-w-pdf/shared';
import { clerkMiddleware, getAuth } from '@clerk/express';
import { GoogleGenAI } from '@google/genai';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { createApp } from './app.ts';
import { createChunkSearch } from './chunk-search.ts';
import { createDocumentIndex } from './document-index.ts';
import { createDocumentStatusReader } from './document-status.ts';
import { apiEnv, type ApiEnv } from './env.ts';
import { createGeminiAnswerer, createQueryEmbedder } from './gemini.ts';

/** Excerpts given to the model per question: about 8,000 characters of context. */
const CHUNKS_PER_ANSWER = 8;

let env: ApiEnv;
try {
  env = loadEnv(apiEnv);
} catch (error) {
  if (error instanceof EnvValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

// Fail fast when Valkey is down instead of holding upload requests open.
const redis = new Redis(env.VALKEY_URL, {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});

// ioredis retries forever and errors on every attempt: log state changes only.
// Registered before the queue so these listeners run before BullMQ's.
let valkeyDown = false;
redis.on('error', (error: Error) => {
  if (!valkeyDown) {
    valkeyDown = true;
    console.error(`Valkey unavailable, retrying: ${error.message}`);
  }
});
redis.on('ready', () => {
  if (valkeyDown) {
    valkeyDown = false;
    console.log('Valkey reconnected');
  }
});

const queue = new Queue(INGESTION_QUEUE, { connection: redis });
queue.on('error', (error) => {
  if (!valkeyDown) {
    console.error('Queue error:', error.message);
  }
});

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
const embedQuestion = createQueryEmbedder(ai, {
  model: env.GEMINI_EMBEDDING_MODEL,
  dimensions: env.GEMINI_EMBEDDING_DIMENSIONS,
});
const chunks = createChunkSearch({
  url: env.QDRANT_URL,
  apiKey: env.QDRANT_API_KEY,
  collection: env.QDRANT_COLLECTION,
});

const pdfs = createPdfStore(env);

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  version: env.APP_VERSION,
  verifySession: clerkMiddleware({
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
    // Only accept session tokens issued to the web app.
    authorizedParties: [env.CORS_ORIGIN],
  }),
  getUserId: (req) => getAuth(req).userId,
  pdfs,
  maxUploadBytes: env.MAX_UPLOAD_MB * 1024 * 1024,
  documentIndex: createDocumentIndex(redis),
  deleteChunks: chunks.deleteDocument,
  // remove() returns 0 when a worker has locked the job, and 1 otherwise, including
  // when there is no job (already removed).
  removeJob: async (documentId) => (await queue.remove(documentId)) === 1,
  enqueueIngestion: async (job: IngestionJob) => {
    await queue.add('ingest', job, {
      jobId: job.documentId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    });
  },
  getDocumentStatus: createDocumentStatusReader({
    getJob: (documentId) => queue.getJob(documentId),
    findStoredDocument: chunks.describe,
  }),
  retrieveChunks: async (documentId, userId, question) =>
    chunks.search(
      documentId,
      userId,
      await embedQuestion(question),
      CHUNKS_PER_ANSWER,
    ),
  answerQuestion: createGeminiAnswerer(ai, { model: env.GEMINI_CHAT_MODEL }),
  log: (message) => {
    console.log(message);
  },
  healthChecks: {
    valkey: () => Promise.resolve(redis.status === 'ready'),
    qdrant: async () => {
      const response = await fetch(new URL('/readyz', env.QDRANT_URL), {
        headers: env.QDRANT_API_KEY ? { 'api-key': env.QDRANT_API_KEY } : {},
        signal: AbortSignal.timeout(2_000),
      });
      return response.ok;
    },
    storage: pdfs.isReachable,
  },
});

const server = app.listen(env.API_PORT, () => {
  console.log(
    `API listening on http://localhost:${env.API_PORT} (version ${env.APP_VERSION})`,
  );
});

async function shutdown(): Promise<void> {
  server.close();
  await queue.close().catch(() => undefined);
  // disconnect() needs no round trip, so it also works while Valkey is unreachable.
  redis.disconnect();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
