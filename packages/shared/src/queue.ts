import { z } from 'zod';

/** Contract between the API (producer) and the worker (consumer) of the ingestion queue. */
export const INGESTION_QUEUE = 'pdf-ingestion';

export const ingestionJobSchema = z.object({
  documentId: z.uuid(),
  /** Clerk id of the user who uploaded the document and the only one who may read it. */
  userId: z.string().min(1),
  /** Absolute path of the stored PDF inside UPLOAD_DIR. */
  filePath: z.string().min(1),
  /** File name as uploaded by the user, for display only. Never used as a path. */
  originalName: z.string().min(1),
});

export type IngestionJob = z.infer<typeof ingestionJobSchema>;
