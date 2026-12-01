import { describe, expect, it } from 'vitest';

import { chunkPages } from './chunk.ts';

const sentence = (n: number) => `Sentence number ${n} talks about topic ${n}.`;
const longPage = Array.from({ length: 60 }, (_, i) => sentence(i)).join(' ');

describe('chunkPages', () => {
  it('keeps short pages as single chunks with 1-based page numbers', () => {
    expect(chunkPages(['Hello world.', 'Second page.'])).toEqual([
      { page: 1, index: 0, text: 'Hello world.' },
      { page: 2, index: 1, text: 'Second page.' },
    ]);
  });

  it('skips empty pages without breaking page numbers or the chunk index', () => {
    const chunks = chunkPages([
      '  ',
      'Text on page two.',
      '\n\n',
      'Page four.',
    ]);

    expect(chunks.map(({ page, index }) => ({ page, index }))).toEqual([
      { page: 2, index: 0 },
      { page: 4, index: 1 },
    ]);
  });

  it('collapses whitespace', () => {
    expect(chunkPages(['  many \n\n spaces\tand\nlines  '])[0]?.text).toBe(
      'many spaces and lines',
    );
  });

  it('never exceeds the chunk size', () => {
    const chunks = chunkPages([longPage], { size: 300, overlap: 60 });

    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(300);
    }
  });

  it('breaks at sentence ends when possible', () => {
    const chunks = chunkPages([longPage], { size: 300, overlap: 60 });

    for (const chunk of chunks.slice(0, -1)) {
      expect(chunk.text).toMatch(/\.$/);
    }
  });

  it('loses no text and overlaps consecutive chunks', () => {
    const chunks = chunkPages([longPage], { size: 300, overlap: 60 });

    for (let n = 0; n < 60; n++) {
      expect(chunks.some((chunk) => chunk.text.includes(sentence(n)))).toBe(
        true,
      );
    }
    for (let i = 1; i < chunks.length; i++) {
      const previous = chunks[i - 1]?.text ?? '';
      const firstWords = chunks[i]?.text.split(' ').slice(0, 3).join(' ') ?? '';
      expect(previous).toContain(firstWords);
    }
  });

  it('never starts a chunk in the middle of a word', () => {
    const words = longPage.split(' ');
    const chunks = chunkPages([longPage], { size: 300, overlap: 60 });

    for (const chunk of chunks) {
      expect(words).toContain(chunk.text.split(' ')[0]);
    }
  });

  it('hard-splits text without spaces', () => {
    const chunks = chunkPages(['x'.repeat(250)], { size: 100, overlap: 20 });

    expect(chunks.map((chunk) => chunk.text.length)).toEqual([100, 100, 50]);
  });

  it('rejects an overlap that is not smaller than the size', () => {
    expect(() => chunkPages(['text'], { size: 100, overlap: 100 })).toThrow(
      RangeError,
    );
  });
});
