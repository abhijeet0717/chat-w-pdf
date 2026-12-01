import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  EnvValidationError,
  loadEnv,
  geminiEnv,
  qdrantEnv,
  storageEnv,
  valkeyEnv,
} from './env.ts';

const schema = z.object({
  ...geminiEnv.shape,
  ...valkeyEnv.shape,
  ...qdrantEnv.shape,
});

describe('loadEnv', () => {
  it('applies defaults when only required variables are set', () => {
    const env = loadEnv(schema, { GEMINI_API_KEY: 'test-key' });

    expect(env).toEqual({
      GEMINI_API_KEY: 'test-key',
      GEMINI_EMBEDDING_MODEL: 'gemini-embedding-2',
      GEMINI_EMBEDDING_DIMENSIONS: 768,
      VALKEY_URL: 'redis://localhost:6379',
      QDRANT_URL: 'http://localhost:6333',
      QDRANT_COLLECTION: 'documents',
    });
  });

  it('drops variables the schema does not declare', () => {
    const env = loadEnv(schema, { GEMINI_API_KEY: 'test-key', UNRELATED: 'x' });

    expect(env).not.toHaveProperty('UNRELATED');
  });

  it('parses embedding dimensions from a string', () => {
    const env = loadEnv(schema, {
      GEMINI_API_KEY: 'test-key',
      GEMINI_EMBEDDING_DIMENSIONS: '1536',
    });

    expect(env.GEMINI_EMBEDDING_DIMENSIONS).toBe(1536);
  });

  it('rejects embedding dimensions outside what Gemini supports', () => {
    expect(() =>
      loadEnv(schema, {
        GEMINI_API_KEY: 'test-key',
        GEMINI_EMBEDDING_DIMENSIONS: '4096',
      }),
    ).toThrow(/GEMINI_EMBEDDING_DIMENSIONS/);
  });

  it('reports every invalid variable in one error', () => {
    const run = () =>
      loadEnv(schema, { GEMINI_API_KEY: '', QDRANT_URL: 'not a url' });

    expect(run).toThrow(EnvValidationError);
    expect(run).toThrow(/GEMINI_API_KEY/);
    expect(run).toThrow(/QDRANT_URL/);
  });

  it('never includes variable values in the error message', () => {
    const secret = 'super-secret-value';

    expect(() =>
      loadEnv(schema, { GEMINI_API_KEY: 'test-key', VALKEY_URL: secret }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining(secret) as unknown,
      }),
    );
  });
});

describe('storageEnv', () => {
  const repoRoot = resolve(import.meta.dirname, '../../..');

  it('resolves a relative UPLOAD_DIR against the repository root', () => {
    const env = loadEnv(storageEnv, { UPLOAD_DIR: './data/uploads' });

    expect(env.UPLOAD_DIR).toBe(resolve(repoRoot, 'data/uploads'));
  });

  it('defaults to <repo>/uploads', () => {
    expect(loadEnv(storageEnv, {}).UPLOAD_DIR).toBe(
      resolve(repoRoot, 'uploads'),
    );
  });

  it('keeps an absolute UPLOAD_DIR unchanged', () => {
    expect(
      loadEnv(storageEnv, { UPLOAD_DIR: '/var/data/uploads' }).UPLOAD_DIR,
    ).toBe('/var/data/uploads');
  });
});
