import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  EnvValidationError,
  loadEnv,
  openAIEnv,
  qdrantEnv,
  valkeyEnv,
} from './env.ts';

const schema = z.object({
  ...openAIEnv.shape,
  ...valkeyEnv.shape,
  ...qdrantEnv.shape,
});

describe('loadEnv', () => {
  it('applies defaults when only required variables are set', () => {
    const env = loadEnv(schema, { OPENAI_API_KEY: 'sk-test' });

    expect(env).toEqual({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_EMBEDDING_MODEL: 'text-embedding-3-small',
      VALKEY_URL: 'redis://localhost:6379',
      QDRANT_URL: 'http://localhost:6333',
      QDRANT_COLLECTION: 'documents',
    });
  });

  it('drops variables the schema does not declare', () => {
    const env = loadEnv(schema, { OPENAI_API_KEY: 'sk-test', UNRELATED: 'x' });

    expect(env).not.toHaveProperty('UNRELATED');
  });

  it('reports every invalid variable in one error', () => {
    const run = () =>
      loadEnv(schema, { OPENAI_API_KEY: '', QDRANT_URL: 'not a url' });

    expect(run).toThrow(EnvValidationError);
    expect(run).toThrow(/OPENAI_API_KEY/);
    expect(run).toThrow(/QDRANT_URL/);
  });

  it('never includes variable values in the error message', () => {
    const secret = 'super-secret-value';

    expect(() =>
      loadEnv(schema, { OPENAI_API_KEY: 'sk-test', VALKEY_URL: secret }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining(secret) as unknown,
      }),
    );
  });
});
