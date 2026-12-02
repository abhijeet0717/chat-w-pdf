import {
  createPdfStore,
  EnvValidationError,
  INGESTION_QUEUE,
  loadEnv,
} from '@chat-w-pdf/shared';
import { GoogleGenAI } from '@google/genai';
import { UnrecoverableError, Worker } from 'bullmq';
import { Redis } from 'ioredis';

import { createGeminiEmbedder } from './embeddings.ts';
import { ingestDocument, type IngestResult } from './ingest.ts';
import { extractPages } from './pdf.ts';
import { createQdrantStore } from './vector-store.ts';
import { workerEnv, type WorkerEnv } from './env.ts';

let env: WorkerEnv;
try {
  env = loadEnv(workerEnv);
} catch (error) {
  if (error instanceof EnvValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

// BullMQ workers block on Valkey and require unlimited retries per request.
const connection = new Redis(env.VALKEY_URL, { maxRetriesPerRequest: null });

// ioredis retries forever and errors on every attempt: log state changes only.
// Registered before the worker so these listeners run before BullMQ's.
let valkeyDown = false;
connection.on('error', (error: Error) => {
  if (!valkeyDown) {
    valkeyDown = true;
    console.error(`Valkey unavailable, retrying: ${error.message}`);
  }
});
connection.on('ready', () => {
  if (valkeyDown) {
    valkeyDown = false;
    console.log('Valkey reconnected');
  }
});

const pdfs = createPdfStore(env);

const deps = {
  readPdf: pdfs.get,
  extractPages,
  embed: createGeminiEmbedder(new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }), {
    model: env.GEMINI_EMBEDDING_MODEL,
    dimensions: env.GEMINI_EMBEDDING_DIMENSIONS,
    requestsPerMinute: env.GEMINI_EMBEDDING_REQUESTS_PER_MINUTE,
    onWait: (ms, reason) => {
      console.log(`Waiting ${Math.ceil(ms / 1000)}s: ${reason}`);
    },
  }),
  store: createQdrantStore({
    url: env.QDRANT_URL,
    apiKey: env.QDRANT_API_KEY,
    collection: env.QDRANT_COLLECTION,
    dimensions: env.GEMINI_EMBEDDING_DIMENSIONS,
  }),
};

const worker = new Worker<unknown, IngestResult>(
  INGESTION_QUEUE,
  (job) => ingestDocument(job.data, deps),
  { connection, concurrency: env.WORKER_CONCURRENCY },
);

worker.on('ready', () => {
  console.log(
    `Worker listening on "${INGESTION_QUEUE}" (concurrency ${env.WORKER_CONCURRENCY})`,
  );
});
worker.on('active', (job) => {
  console.log(`Processing ${job.id}`);
});
worker.on('completed', (job, result) => {
  console.log(
    `Ingested ${job.id}: ${result.chunks} chunks from ${result.pages} pages`,
  );
});
worker.on('failed', (job, error) => {
  const maxAttempts = job?.opts.attempts ?? 1;
  const willRetry =
    job !== undefined &&
    !(error instanceof UnrecoverableError) &&
    job.attemptsMade < maxAttempts;
  const attempt = job ? ` (attempt ${job.attemptsMade}/${maxAttempts})` : '';
  console.error(
    `Failed ${job?.id ?? 'unknown job'}${attempt}, ${willRetry ? 'will retry' : 'giving up'}: ${error.message}`,
  );
});
worker.on('error', (error) => {
  if (!valkeyDown) {
    console.error('Worker error:', error.message);
  }
});

async function shutdown(): Promise<void> {
  // Waits for running jobs to finish before closing.
  await worker.close().catch(() => undefined);
  connection.disconnect();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
