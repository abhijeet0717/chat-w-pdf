import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import type { ObjectStorageEnv } from './env.ts';

/**
 * Uploaded PDFs, kept in S3-compatible object storage so the API (which stores them)
 * and the worker (which reads them) can run on different machines.
 */
export interface PdfStore {
  put: (documentId: string, bytes: Uint8Array) => Promise<void>;
  /** The PDF's bytes, or undefined when it doesn't exist. */
  get: (documentId: string) => Promise<Uint8Array | undefined>;
  /** Deletes the PDF. Deleting one that doesn't exist is not an error. */
  delete: (documentId: string) => Promise<void>;
  /** Whether the bucket answers, with these credentials, within two seconds. */
  isReachable: () => Promise<boolean>;
}

/** Object key of a document's PDF. Built from the id only, never the file name. */
export function pdfKey(documentId: string): string {
  return `documents/${documentId}.pdf`;
}

export function createPdfStore(env: ObjectStorageEnv): PdfStore {
  const client = new S3Client({
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
  const Bucket = env.S3_BUCKET;

  return {
    async put(documentId, bytes) {
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: pdfKey(documentId),
          Body: bytes,
          ContentType: 'application/pdf',
        }),
      );
    },

    async get(documentId) {
      try {
        const { Body } = await client.send(
          new GetObjectCommand({ Bucket, Key: pdfKey(documentId) }),
        );
        return Body ? await Body.transformToByteArray() : undefined;
      } catch (error) {
        if (error instanceof NoSuchKey) {
          return undefined;
        }
        throw error;
      }
    },

    async delete(documentId) {
      await client.send(
        new DeleteObjectCommand({ Bucket, Key: pdfKey(documentId) }),
      );
    },

    async isReachable() {
      try {
        await client.send(new HeadBucketCommand({ Bucket }), {
          abortSignal: AbortSignal.timeout(2_000),
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
