import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  EnvValidationError,
  loadEnv,
  geminiEnv,
  objectStorageEnv,
  qdrantEnv,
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

describe('objectStorageEnv', () => {
  const required = {
    S3_BUCKET: 'chat-w-pdf',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
  };

  it('defaults to AWS-style addressing without a custom endpoint', () => {
    expect(loadEnv(objectStorageEnv, required)).toEqual({
      ...required,
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: false,
    });
  });

  it('parses path-style addressing for a local endpoint', () => {
    const env = loadEnv(objectStorageEnv, {
      ...required,
      S3_ENDPOINT: 'http://localhost:9000',
      S3_FORCE_PATH_STYLE: 'true',
    });

    expect(env.S3_ENDPOINT).toBe('http://localhost:9000');
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('requires the bucket and credentials', () => {
    expect(() => loadEnv(objectStorageEnv, {})).toThrow(
      /S3_BUCKET[\s\S]*S3_ACCESS_KEY_ID[\s\S]*S3_SECRET_ACCESS_KEY/,
    );
  });
});
