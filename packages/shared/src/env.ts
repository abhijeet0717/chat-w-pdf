import { z } from 'zod';

/**
 * Environment variables shared by more than one app. Each app combines the
 * groups it needs with its own variables and passes the result to `loadEnv`.
 */

/**
 * The API (query embeddings) and the worker (chunk embeddings) must use the same
 * model and dimensions, or search results are meaningless. Changing either one
 * requires re-embedding every stored document.
 */
export const geminiEnv = z.object({
  GEMINI_API_KEY: z.string().min(1),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-2'),
  /** Gemini supports 128–3072; 768, 1536 and 3072 are the recommended sizes. */
  GEMINI_EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .min(128)
    .max(3072)
    .default(768),
});

/** Valkey backs the BullMQ ingestion queue and each user's document list. */
export const valkeyEnv = z.object({
  VALKEY_URL: z.url().default('redis://localhost:6379'),
});

export const qdrantEnv = z.object({
  QDRANT_URL: z.url().default('http://localhost:6333'),
  QDRANT_API_KEY: z.string().min(1).optional(),
  QDRANT_COLLECTION: z.string().min(1).default('documents'),
});

/**
 * S3-compatible object storage for uploaded PDFs: the API stores them and the
 * worker reads them. Locally that is RustFS from docker-compose.yml; in production
 * any S3-compatible service, such as Cloudflare R2 or AWS S3.
 */
export const objectStorageEnv = z.object({
  S3_BUCKET: z.string().min(1),
  /** Leave unset for AWS S3; set it for any other provider. */
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  /** Address buckets as `endpoint/bucket` instead of `bucket.endpoint`. RustFS needs it. */
  S3_FORCE_PATH_STYLE: z.stringbool().default(false),
});

export type ObjectStorageEnv = z.output<typeof objectStorageEnv>;

export class EnvValidationError extends Error {
  override name = 'EnvValidationError';
}

type EnvSource = Record<string, string | undefined>;

/**
 * Validates environment variables against `schema` and returns the typed result.
 * Throws an `EnvValidationError` listing every invalid variable by name. Values are
 * never included in the message, so secrets cannot leak into logs.
 */
export function loadEnv<T extends z.ZodType>(
  schema: T,
  source: EnvSource = process.env,
): z.output<T> {
  const result = schema.safeParse(source);
  if (result.success) {
    return result.data;
  }

  const problems = result.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n');
  throw new EnvValidationError(`Invalid environment variables:\n${problems}`);
}
