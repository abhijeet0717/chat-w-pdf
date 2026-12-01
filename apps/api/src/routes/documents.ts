import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { IngestionJob } from '@chat-w-pdf/shared';
import { Router } from 'express';
import multer from 'multer';

import { HttpError } from '../http-error.ts';

export interface DocumentsOptions {
  uploadDir: string;
  maxUploadBytes: number;
  enqueueIngestion: (job: IngestionJob) => Promise<void>;
}

const PDF_SIGNATURE = '%PDF-';
/** The PDF spec allows the signature anywhere in the first 1024 bytes. */
const SIGNATURE_WINDOW = 1024;

export function documentsRouter({
  uploadDir,
  maxUploadBytes,
  enqueueIngestion,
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
        filePath,
        originalName: file.originalname,
      });
    } catch (error) {
      await rm(filePath, { force: true });
      throw error;
    }

    res.status(202).json({ documentId, status: 'queued' });
  });

  return router;
}
