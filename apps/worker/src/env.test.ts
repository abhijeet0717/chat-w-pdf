import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadEnv } from '@chat-w-pdf/shared';
import { describe, expect, it } from 'vitest';

import { workerEnv } from './env.ts';

describe('workerEnv', () => {
  it('requires the Gemini API key and defaults the rest', () => {
    expect(() => loadEnv(workerEnv, {})).toThrow(/GEMINI_API_KEY/);
    expect(
      loadEnv(workerEnv, { GEMINI_API_KEY: 'key' }).WORKER_CONCURRENCY,
    ).toBe(2);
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
      Object.keys(workerEnv.shape).filter((key) => !documented.has(key)),
    ).toEqual([]);
  });
});
