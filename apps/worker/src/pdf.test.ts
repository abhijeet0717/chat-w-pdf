import { describe, expect, it } from 'vitest';

import { extractPages } from './pdf.ts';
import { makePdf } from './test-helpers.ts';

describe('extractPages', () => {
  it('returns the text of each page in order', async () => {
    const pages = await extractPages(
      makePdf(['First page text.', '', 'Third (and last) page.']),
    );

    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('First page text.');
    expect(pages[1]?.trim()).toBe('');
    expect(pages[2]).toContain('Third (and last) page.');
  });

  it('rejects data that is not a PDF', async () => {
    await expect(
      extractPages(new TextEncoder().encode('not a pdf')),
    ).rejects.toThrow();
  });
});
