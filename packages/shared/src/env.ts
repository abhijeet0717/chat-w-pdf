import { resolve } from 'node:path';

import { z } from 'zod';

/** Repository root. This package runs from source, so the path is stable. */
const repoRoot = resolve(import.meta.dirname, '../../..');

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
 * The API writes uploaded files here and the worker reads them. Relative paths
 * resolve against the repository root, not the working directory, because the
 * API and worker run from different directories but must share this folder.
 */
export const storageEnv = z.object({
  UPLOAD_DIR: z
    .string()
    .min(1)
    .default('uploads')
    .transform((dir) => resolve(repoRoot, dir)),
});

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
