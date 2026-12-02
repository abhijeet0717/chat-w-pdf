import { z } from 'zod';

/**
 * Contract between the worker (stores chunk vectors) and the API (searches them).
 * Both must format text the same way and agree on the stored payload.
 */

/** Payload stored with every chunk vector in Qdrant. */
export const chunkPayloadSchema = z.object({
  documentId: z.uuid(),
  /** Clerk id of the document's owner. Every search filters on it. */
  userId: z.string().min(1),
  /** File name as uploaded, for display only. */
  documentName: z.string(),
  /** 1-based page number. */
  page: z.number().int().positive(),
  /** Position of the chunk within the document. */
  chunkIndex: z.number().int().nonnegative(),
  text: z.string(),
});

export type ChunkPayload = z.infer<typeof chunkPayloadSchema>;

/**
 * gemini-embedding-2 takes the retrieval task as a text prefix rather than a
 * `taskType` option. Documents and queries use different prefixes.
 */
export function formatDocumentText(title: string, text: string): string {
  return `title: ${title} | text: ${text}`;
}

export function formatQueryText(query: string): string {
  return `task: search result | query: ${query}`;
}
