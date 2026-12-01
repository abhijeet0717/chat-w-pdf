import { mkdir } from 'node:fs/promises';

import {
  EnvValidationError,
  INGESTION_QUEUE,
  loadEnv,
  type IngestionJob,
} from '@chat-w-pdf/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

import { createApp } from './app.ts';
import { apiEnv, type ApiEnv } from './env.ts';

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

await mkdir(env.UPLOAD_DIR, { recursive: true });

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

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  uploadDir: env.UPLOAD_DIR,
  maxUploadBytes: env.MAX_UPLOAD_MB * 1024 * 1024,
  enqueueIngestion: async (job: IngestionJob) => {
    await queue.add('ingest', job, {
      jobId: job.documentId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    });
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
  },
});

const server = app.listen(env.API_PORT, () => {
  console.log(`API listening on http://localhost:${env.API_PORT}`);
});

async function shutdown(): Promise<void> {
  server.close();
  await queue.close().catch(() => undefined);
  // disconnect() needs no round trip, so it also works while Valkey is unreachable.
  redis.disconnect();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
