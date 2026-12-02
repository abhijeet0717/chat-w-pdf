import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import type {
  DocumentDetails,
  DocumentListResponse,
  DocumentSummary,
} from '@chat-w-pdf/shared/api';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { signedInUserId } from '../auth.ts';
import type { DocumentIndex } from '../document-index.ts';
import { HttpError } from '../http-error.ts';

export interface DocumentsOptions {
  uploadDir: string;
  maxUploadBytes: number;
  enqueueIngestion: (job: IngestionJob) => Promise<void>;
  /** Each user's uploads, for the document list. */
  documentIndex: DocumentIndex;
  /** Deletes the stored chunks of a user's document. */
  deleteChunks: (documentId: string, userId: string) => Promise<void>;
  /** Removes a finished ingestion job; false when a worker holds it. */
  removeJob: (documentId: string) => Promise<boolean>;
  /** Undefined when the document doesn't exist or belongs to another user. */
  getDocumentStatus: (
    documentId: string,
    userId: string,
  ) => Promise<DocumentDetails | undefined>;
}

/** Documents returned by `GET /documents`, newest first. */
export const LISTED_DOCUMENTS = 100;

const PDF_SIGNATURE = '%PDF-';
/** The PDF spec allows the signature anywhere in the first 1024 bytes. */
const SIGNATURE_WINDOW = 1024;

/** Validates a document id from the URL. Anything that is not a UUID cannot exist. */
export function parseDocumentId(value: string): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) {
    throw new HttpError(404, 'Document not found.');
  }
  return result.data;
}

export function documentsRouter({
  uploadDir,
  maxUploadBytes,
  enqueueIngestion,
  documentIndex,
  deleteChunks,
  removeJob,
  getDocumentStatus,
}: DocumentsOptions): Router {
  const filePathOf = (documentId: string) =>
    join(uploadDir, `${documentId}.pdf`);

  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes, files: 1 },
    defParamCharset: 'utf8',
  });

  router.post('/documents', upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      throw new HttpError(400, 'Attach a PDF in the "file" form field.');
    }
    // Check the content itself: the file name and MIME type are chosen by the client.
    if (!file.buffer.subarray(0, SIGNATURE_WINDOW).includes(PDF_SIGNATURE)) {
      throw new HttpError(415, 'Only PDF files are accepted.');
    }

    // Store under a generated name; the user's file name never touches the file system.
    const documentId = randomUUID();
    const userId = signedInUserId(res);
    const filePath = filePathOf(documentId);
    await writeFile(filePath, file.buffer, { flag: 'wx' });

    // Listed before it is queued, so a document is never processed without a record.
    try {
      await documentIndex.add(userId, {
        documentId,
        name: file.originalname,
        uploadedAt: Date.now(),
      });
      await enqueueIngestion({
        documentId,
        userId,
        filePath,
        originalName: file.originalname,
      });
    } catch (error) {
      await Promise.allSettled([
        rm(filePath, { force: true }),
        documentIndex.remove(userId, documentId),
      ]);
      throw error;
    }

    res.status(202).json({ documentId, status: 'queued' });
  });

  router.get('/documents', async (_req, res) => {
    const userId = signedInUserId(res);
    const records = await documentIndex.list(userId, LISTED_DOCUMENTS);
    const documents = await Promise.all(
      records.map(
        async ({
          documentId,
          name,
          uploadedAt,
        }): Promise<DocumentSummary | undefined> => {
          const details = await getDocumentStatus(documentId, userId);
          // Without a job or stored chunks there is nothing left to open.
          return details
            ? {
                ...details,
                documentId,
                name,
                uploadedAt: new Date(uploadedAt).toISOString(),
              }
            : undefined;
        },
      ),
    );
    const body: DocumentListResponse = {
      documents: documents.filter((document) => document !== undefined),
    };
    res.json(body);
  });

  router.get('/documents/:documentId', async (req, res) => {
    const documentId = parseDocumentId(req.params.documentId);
    // Someone else's document is reported as missing, so ids reveal nothing.
    const status = await getDocumentStatus(documentId, signedInUserId(res));
    if (!status) {
      throw new HttpError(404, 'Document not found.');
    }
    res.json({ documentId, ...status });
  });

  /**
   * Deletes a document with everything stored for it: ingestion job, the PDF, its
   * place in the document list and its chunks. Each step is safe to repeat. The
   * chunks go last because, once the job is gone, they are what proves the document
   * exists, so a request that failed part-way can simply be sent again.
   */
  router.delete('/documents/:documentId', async (req, res) => {
    const documentId = parseDocumentId(req.params.documentId);
    const userId = signedInUserId(res);
    const details = await getDocumentStatus(documentId, userId);
    if (!details) {
      throw new HttpError(404, 'Document not found.');
    }
    const stillProcessing = new HttpError(
      409,
      'This document is still being processed. Delete it once it’s ready.',
    );
    // Deleting now would race the worker, which could store chunks afterwards.
    if (details.status === 'queued' || details.status === 'processing') {
      throw stillProcessing;
    }

    if (!(await removeJob(documentId))) {
      throw stillProcessing;
    }
    await rm(filePathOf(documentId), { force: true });
    await documentIndex.remove(userId, documentId);
    await deleteChunks(documentId, userId);
    res.status(204).end();
  });

  return router;
}
