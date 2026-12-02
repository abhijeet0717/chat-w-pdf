import { describe, expect, it } from 'vitest';

import {
  chunkPayloadSchema,
  formatDocumentText,
  formatQueryText,
} from './retrieval.ts';

describe('embedding prefixes', () => {
  it('uses the gemini-embedding-2 document prefix', () => {
    expect(formatDocumentText('Report.pdf', 'Revenue grew.')).toBe(
      'title: Report.pdf | text: Revenue grew.',
    );
  });

  it('uses the gemini-embedding-2 search query prefix', () => {
    expect(formatQueryText('How did revenue change?')).toBe(
      'task: search result | query: How did revenue change?',
    );
  });
});

describe('chunkPayloadSchema', () => {
  it('rejects payloads missing fields the API relies on', () => {
    const result = chunkPayloadSchema.safeParse({
      documentId: '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e',
      text: 'Revenue grew.',
    });

    expect(result.success).toBe(false);
  });
});
