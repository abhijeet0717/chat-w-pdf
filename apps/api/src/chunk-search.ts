import { chunkPayloadSchema } from '@chat-w-pdf/shared';
import { QdrantClient } from '@qdrant/js-client-rest';

import type { RetrievedChunk } from './prompt.ts';

export interface ChunkSearch {
  /** The chunks of one document most similar to `vector`, best match first. */
  search: (
    documentId: string,
    vector: number[],
    limit: number,
  ) => Promise<RetrievedChunk[]>;
  count: (documentId: string) => Promise<number>;
}

export interface ChunkSearchOptions {
  url: string;
  apiKey?: string | undefined;
  collection: string;
}

/**
 * Reads the chunks the worker stores. The worker creates the collection, so until
 * the first document is ingested every search finds nothing.
 */
export function createChunkSearch({
  url,
  apiKey,
  collection,
}: ChunkSearchOptions): ChunkSearch {
  const client = new QdrantClient({ url, ...(apiKey ? { apiKey } : {}) });
  const byDocument = (documentId: string) => ({
    must: [{ key: 'documentId', match: { value: documentId } }],
  });

  /** Treats a missing collection as empty and rethrows every other error. */
  async function orEmpty<T>(request: Promise<T>, empty: T): Promise<T> {
    try {
      return await request;
    } catch (error) {
      const { exists } = await client.collectionExists(collection);
      if (!exists) {
        return empty;
      }
      throw error;
    }
  }

  return {
    async search(documentId, vector, limit) {
      const { points } = await orEmpty(
        client.query(collection, {
          query: vector,
          filter: byDocument(documentId),
          limit,
          with_payload: true,
        }),
        { points: [] },
      );
      return points.map((point) => ({
        ...chunkPayloadSchema.parse(point.payload),
        score: point.score,
      }));
    },

    async count(documentId) {
      const { count } = await orEmpty(
        client.count(collection, {
          filter: byDocument(documentId),
          exact: true,
        }),
        { count: 0 },
      );
      return count;
    },
  };
}
