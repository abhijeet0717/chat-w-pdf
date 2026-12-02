import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import { afterEach, beforeEach, vi } from 'vitest';

import type { DocumentDetails } from '@chat-w-pdf/shared/api';

import { createApp, type AppOptions } from './app.ts';
import type { DocumentIndex } from './document-index.ts';
import type { AnswerQuestion } from './gemini.ts';
import type { RetrievedChunk } from './prompt.ts';

/** The user every test request is signed in as, unless a test signs out. */
export const TEST_USER_ID = 'user_owner';

/**
 * Creates an app backed by a temporary upload directory and stubbed services. Requests
 * are signed in as TEST_USER_ID; make `getUserId` return undefined to sign out.
 */
export function useTestApp(overrides: Partial<AppOptions> = {}) {
  const context = {
    uploadDir: '',
    getUserId: vi.fn<(req: unknown) => string | undefined>(),
    enqueueIngestion: vi.fn<(job: IngestionJob) => Promise<void>>(),
    deleteChunks:
      vi.fn<(documentId: string, userId: string) => Promise<void>>(),
    removeJob: vi.fn<(documentId: string) => Promise<boolean>>(),
    documentIndex: {
      add: vi.fn<DocumentIndex['add']>(),
      remove: vi.fn<DocumentIndex['remove']>(),
      list: vi.fn<DocumentIndex['list']>(),
    },
    getDocumentStatus:
      vi.fn<
        (
          documentId: string,
          userId: string,
        ) => Promise<DocumentDetails | undefined>
      >(),
    retrieveChunks:
      vi.fn<
        (
          documentId: string,
          userId: string,
          question: string,
        ) => Promise<RetrievedChunk[]>
      >(),
    answerQuestion: vi.fn<AnswerQuestion>(),
    app: undefined as unknown as ReturnType<typeof createApp>,
  };

  beforeEach(async () => {
    context.uploadDir = await mkdtemp(join(tmpdir(), 'chat-w-pdf-api-'));
    context.getUserId.mockReset().mockReturnValue(TEST_USER_ID);
    context.enqueueIngestion.mockReset().mockResolvedValue(undefined);
    context.deleteChunks.mockReset().mockResolvedValue(undefined);
    context.removeJob.mockReset().mockResolvedValue(true);
    context.documentIndex.add.mockReset().mockResolvedValue(undefined);
    context.documentIndex.remove.mockReset().mockResolvedValue(undefined);
    context.documentIndex.list.mockReset().mockResolvedValue([]);
    context.getDocumentStatus.mockReset().mockResolvedValue(undefined);
    context.retrieveChunks.mockReset().mockResolvedValue([]);
    context.answerQuestion.mockReset();
    context.app = createApp({
      corsOrigin: 'http://localhost:3000',
      uploadDir: context.uploadDir,
      getUserId: context.getUserId,
      maxUploadBytes: 1024 * 1024,
      enqueueIngestion: context.enqueueIngestion,
      documentIndex: context.documentIndex,
      deleteChunks: context.deleteChunks,
      removeJob: context.removeJob,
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
