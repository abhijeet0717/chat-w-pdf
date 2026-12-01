import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import { afterEach, beforeEach, vi } from 'vitest';

import { createApp, type AppOptions } from './app.ts';

/** Creates an app backed by a temporary upload directory and stubbed services. */
export function useTestApp(overrides: Partial<AppOptions> = {}) {
  const context = {
    uploadDir: '',
    enqueueIngestion: vi.fn<(job: IngestionJob) => Promise<void>>(),
    app: undefined as unknown as ReturnType<typeof createApp>,
  };

  beforeEach(async () => {
    context.uploadDir = await mkdtemp(join(tmpdir(), 'chat-w-pdf-api-'));
    context.enqueueIngestion.mockReset().mockResolvedValue(undefined);
    context.app = createApp({
      corsOrigin: 'http://localhost:3000',
      uploadDir: context.uploadDir,
      maxUploadBytes: 1024 * 1024,
      enqueueIngestion: context.enqueueIngestion,
      healthChecks: {},
      ...overrides,
    });
  });

  afterEach(async () => {
    await rm(context.uploadDir, { recursive: true, force: true });
  });

  return context;
}
