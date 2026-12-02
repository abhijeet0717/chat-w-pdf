import { describe, expect, it } from 'vitest';

import { splitCitations } from './citations.ts';

describe('splitCitations', () => {
  it('finds single-page citations', () => {
    expect(splitCitations('Revenue grew 12% (p. 3).')).toEqual([
      'Revenue grew 12% ',
      { label: 'p. 3', pages: [3] },
      '.',
    ]);
  });

  it('finds lists and ranges of pages', () => {
    expect(splitCitations('See (pp. 3, 7) and (pp. 10–12)')).toEqual([
      'See ',
      { label: 'pp. 3, 7', pages: [3, 7] },
      ' and ',
      { label: 'pp. 10–12', pages: [10, 11, 12] },
    ]);
  });

  it('normalises a missing space after "p."', () => {
    expect(splitCitations('(p.5)')).toEqual([{ label: 'p. 5', pages: [5] }]);
  });

  it('leaves other parentheses alone', () => {
    expect(splitCitations('Turnout (in %) rose (2024).')).toEqual([
      'Turnout (in %) rose (2024).',
    ]);
  });

  it('does not expand absurd ranges', () => {
    expect(splitCitations('(pp. 1–9999)')).toEqual([
      { label: 'pp. 1–9999', pages: [1] },
    ]);
  });
});
