import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadEnv } from '@chat-w-pdf/shared';
import { describe, expect, it } from 'vitest';

import { apiEnv } from './env.ts';

describe('apiEnv', () => {
  it('applies defaults and parses numbers', () => {
    const env = loadEnv(apiEnv, { GEMINI_API_KEY: 'key', API_PORT: '9000' });

    expect(env.API_PORT).toBe(9000);
    expect(env.MAX_UPLOAD_MB).toBe(20);
    expect(env.CORS_ORIGIN).toBe('http://localhost:3000');
    expect(env.GEMINI_CHAT_MODEL).toBe('gemini-3.8-flash');
  });

  it('requires a Gemini API key to embed questions and write answers', () => {
    expect(() => loadEnv(apiEnv, {})).toThrow('GEMINI_API_KEY');
  });

  it('is fully documented in .env.example', () => {
    const example = readFileSync(
      resolve(import.meta.dirname, '../../../.env.example'),
      'utf8',
    );
    const documented = new Set(
      [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(
        (match) => match[1],
      ),
    );

    expect(
      Object.keys(apiEnv.shape).filter((key) => !documented.has(key)),
    ).toEqual([]);
  });
});
