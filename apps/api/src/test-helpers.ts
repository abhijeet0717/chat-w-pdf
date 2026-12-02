import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import { afterEach, beforeEach, vi } from 'vitest';

import { createApp, type AppOptions } from './app.ts';
import type { DocumentDetails } from '@chat-w-pdf/shared/api';
import type { AnswerQuestion } from './gemini.ts';
import type { RetrievedChunk } from './prompt.ts';

/** Creates an app backed by a temporary upload directory and stubbed services. */
export function useTestApp(overrides: Partial<AppOptions> = {}) {
  const context = {
    uploadDir: '',
    enqueueIngestion: vi.fn<(job: IngestionJob) => Promise<void>>(),
    getDocumentStatus:
      vi.fn<(documentId: string) => Promise<DocumentDetails | undefined>>(),
    retrieveChunks:
      vi.fn<
        (documentId: string, question: string) => Promise<RetrievedChunk[]>
      >(),
    answerQuestion: vi.fn<AnswerQuestion>(),
    app: undefined as unknown as ReturnType<typeof createApp>,
  };

  beforeEach(async () => {
    context.uploadDir = await mkdtemp(join(tmpdir(), 'chat-w-pdf-api-'));
    context.enqueueIngestion.mockReset().mockResolvedValue(undefined);
    context.getDocumentStatus.mockReset().mockResolvedValue(undefined);
    context.retrieveChunks.mockReset().mockResolvedValue([]);
    context.answerQuestion.mockReset();
    context.app = createApp({
      corsOrigin: 'http://localhost:3000',
      uploadDir: context.uploadDir,
      maxUploadBytes: 1024 * 1024,
      enqueueIngestion: context.enqueueIngestion,
      getDocumentStatus: context.getDocumentStatus,
      retrieveChunks: context.retrieveChunks,
      answerQuestion: context.answerQuestion,
      healthChecks: {},
      ...overrides,
    });
  });

  afterEach(async () => {
    await rm(context.uploadDir, { recursive: true, force: true });
  });

  return context;
}
