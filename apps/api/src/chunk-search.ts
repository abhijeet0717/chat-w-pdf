import { chunkPayloadSchema } from '@chat-w-pdf/shared';
import { QdrantClient } from '@qdrant/js-client-rest';

import type { StoredDocument } from './document-status.ts';
import type { RetrievedChunk } from './prompt.ts';

export interface ChunkSearch {
  /** The chunks of one user's document most similar to `vector`, best match first. */
  search: (
    documentId: string,
    userId: string,
    vector: number[],
    limit: number,
  ) => Promise<RetrievedChunk[]>;
  /** Chunk count and file name of a user's document; undefined when it has no chunks. */
  describe: (
    documentId: string,
    userId: string,
  ) => Promise<StoredDocument | undefined>;
  /** Deletes every chunk of a user's document. */
  deleteDocument: (documentId: string, userId: string) => Promise<void>;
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
  // Filtering on the owner too means another user's document id finds nothing.
  const byDocument = (documentId: string, userId: string) => ({
    must: [
      { key: 'documentId', match: { value: documentId } },
      { key: 'userId', match: { value: userId } },
    ],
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
    async search(documentId, userId, vector, limit) {
      const { points } = await orEmpty(
        client.query(collection, {
          query: vector,
          filter: byDocument(documentId, userId),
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

    async describe(documentId, userId) {
      const { count } = await orEmpty(
        client.count(collection, {
          filter: byDocument(documentId, userId),
          exact: true,
        }),
        { count: 0 },
      );
      if (count === 0) {
        return undefined;
      }
      const { points } = await client.scroll(collection, {
        filter: byDocument(documentId, userId),
        limit: 1,
        with_payload: ['documentName'],
        with_vector: false,
      });
      const name = points[0]?.payload?.documentName;
      return {
        chunks: count,
        name: typeof name === 'string' ? name : undefined,
      };
    },

    async deleteDocument(documentId, userId) {
      await orEmpty(
        client.delete(collection, {
          wait: true,
          filter: byDocument(documentId, userId),
        }),
        undefined,
      );
    },
  };
}
