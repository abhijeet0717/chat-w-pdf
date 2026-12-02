import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { geminiEnv, objectStorageEnv, qdrantEnv, valkeyEnv } from './env.ts';

const exampleFile = readFileSync(
  resolve(import.meta.dirname, '../../../.env.example'),
  'utf8',
);

/** Variable names in .env.example, including commented-out ones like `# QDRANT_API_KEY=`. */
const documented = new Set(
  [...exampleFile.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(
    (match) => match[1],
  ),
);

describe('.env.example', () => {
  const schemas = { geminiEnv, valkeyEnv, qdrantEnv, objectStorageEnv };

  for (const [name, schema] of Object.entries(schemas)) {
    it(`documents every variable in ${name}`, () => {
      const missing = Object.keys(schema.shape).filter(
        (key) => !documented.has(key),
      );
      expect(missing).toEqual([]);
    });
  }
});
