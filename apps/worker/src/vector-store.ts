import { QdrantClient } from '@qdrant/js-client-rest';

/** Payload stored with every chunk vector. The API reads these fields when answering questions. */
// A type alias (not an interface) so it is assignable to Qdrant's Record<string, unknown> payload.
export type ChunkPayload = {
  documentId: string;
  documentName: string;
  page: number;
  chunkIndex: number;
  text: string;
};

export interface ChunkPoint {
  id: string;
  vector: number[];
  payload: ChunkPayload;
}

export interface VectorStore {
  /** Replaces all chunks of a document, so retrying a job never leaves duplicates. */
  replaceDocument: (
    documentId: string,
    points: readonly ChunkPoint[],
  ) => Promise<void>;
}

export interface VectorStoreOptions {
  url: string;
  apiKey?: string | undefined;
  collection: string;
  dimensions: number;
}

export function createQdrantStore({
  url,
  apiKey,
  collection,
  dimensions,
}: VectorStoreOptions): VectorStore {
  const client = new QdrantClient({ url, ...(apiKey ? { apiKey } : {}) });
  let ready: Promise<void> | undefined;

  async function ensureCollection(): Promise<void> {
    const { exists } = await client.collectionExists(collection);
    if (!exists) {
      await client.createCollection(collection, {
        vectors: { size: dimensions, distance: 'Cosine' },
      });
      await client.createPayloadIndex(collection, {
        field_name: 'documentId',
        field_schema: 'keyword',
        wait: true,
      });
      return;
    }

    const info = await client.getCollection(collection);
    const vectors = info.config.params.vectors;
    const size =
      vectors && 'size' in vectors && typeof vectors.size === 'number'
        ? vectors.size
        : undefined;
    if (size !== dimensions) {
      throw new Error(
        `Qdrant collection "${collection}" stores ${size ?? 'unknown'}-dimensional vectors, but ` +
          `GEMINI_EMBEDDING_DIMENSIONS is ${dimensions}. Use a new QDRANT_COLLECTION or ` +
          `delete the collection and re-ingest.`,
      );
    }
  }

  return {
    async replaceDocument(documentId, points) {
      // Checked once; reset on failure so the next job tries again (e.g. Qdrant was still starting).
      ready ??= ensureCollection().catch((error: unknown) => {
        ready = undefined;
        throw error;
      });
      await ready;

      await client.delete(collection, {
        wait: true,
        filter: { must: [{ key: 'documentId', match: { value: documentId } }] },
      });
      await client.upsert(collection, { wait: true, points: [...points] });
    },
  };
}
