import type { Redis } from 'ioredis';

/** What the document list knows about an upload. */
export interface DocumentRecord {
  documentId: string;
  name: string;
  /** Milliseconds since the epoch. */
  uploadedAt: number;
}

export interface DocumentIndex {
  add: (userId: string, record: DocumentRecord) => Promise<void>;
  remove: (userId: string, documentId: string) => Promise<void>;
  /** The user's most recent documents, newest first. */
  list: (userId: string, limit: number) => Promise<DocumentRecord[]>;
}

const PREFIX = 'chat-w-pdf:user';

/**
 * Keeps each user's uploads in Valkey: a sorted set of document ids scored by upload
 * time, and a hash of their file names. Processing status is not stored here; it
 * comes from the ingestion job and the stored chunks, as for a single document.
 */
export function createDocumentIndex(redis: Redis): DocumentIndex {
  const idsKey = (userId: string) => `${PREFIX}:${userId}:documents`;
  const namesKey = (userId: string) => `${PREFIX}:${userId}:document-names`;

  /** MULTI resolves even when a command in it fails, so check each result. */
  async function run(transaction: ReturnType<Redis['multi']>): Promise<void> {
    const results = await transaction.exec();
    const failure = results?.find(([error]) => error)?.[0];
    if (failure) {
      throw failure;
    }
  }

  return {
    async add(userId, { documentId, name, uploadedAt }) {
      await run(
        redis
          .multi()
          .zadd(idsKey(userId), uploadedAt, documentId)
          .hset(namesKey(userId), documentId, name),
      );
    },

    async remove(userId, documentId) {
      await run(
        redis
          .multi()
          .zrem(idsKey(userId), documentId)
          .hdel(namesKey(userId), documentId),
      );
    },

    async list(userId, limit) {
      // [id, score, id, score, …], highest score (newest) first.
      const entries = await redis.zrevrange(
        idsKey(userId),
        0,
        limit - 1,
        'WITHSCORES',
      );
      const ids = entries.filter((_, i) => i % 2 === 0);
      if (ids.length === 0) {
        return [];
      }
      const names = await redis.hmget(namesKey(userId), ...ids);
      return ids.flatMap((documentId, i) => {
        const name = names[i];
        return name
          ? [{ documentId, name, uploadedAt: Number(entries[i * 2 + 1]) }]
          : [];
      });
    },
  };
}
