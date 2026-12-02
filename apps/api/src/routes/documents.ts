import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import type { DocumentDetails } from '@chat-w-pdf/shared/api';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { signedInUserId } from '../auth.ts';
import { HttpError } from '../http-error.ts';

export interface DocumentsOptions {
  uploadDir: string;
  maxUploadBytes: number;
  enqueueIngestion: (job: IngestionJob) => Promise<void>;
  /** Undefined when the document doesn't exist or belongs to another user. */
  getDocumentStatus: (
    documentId: string,
    userId: string,
  ) => Promise<DocumentDetails | undefined>;
}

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
  getDocumentStatus,
}: DocumentsOptions): Router {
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
    const filePath = join(uploadDir, `${documentId}.pdf`);
    await writeFile(filePath, file.buffer, { flag: 'wx' });

    try {
      await enqueueIngestion({
        documentId,
        userId: signedInUserId(res),
        filePath,
        originalName: file.originalname,
      });
    } catch (error) {
      await rm(filePath, { force: true });
      throw error;
    }

    res.status(202).json({ documentId, status: 'queued' });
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

  return router;
}
