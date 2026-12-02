/** A page reference such as "(p. 12)" or "(pp. 3, 7)" in an answer. */
export interface Citation {
  /** Text as shown, without parentheses, e.g. "pp. 3, 7". */
  label: string;
  pages: number[];
}

export type CitationPart = string | Citation;

/** The answer prompt asks for "(p. 12)" or "(pp. 3, 7)"; ranges like "pp. 4–6" also occur. */
const CITATION = /\((pp?\.\s?\d+(?:\s?(?:,|–|-|and)\s?\d+)*)\)/g;
/** Guards against expanding a nonsensical range like "pp. 1–9999". */
const MAX_RANGE = 50;

/** Splits text into plain strings and page citations, in order. */
export function splitCitations(text: string): CitationPart[] {
  const parts: CitationPart[] = [];
  let last = 0;

  for (const match of text.matchAll(CITATION)) {
    const label = match[1] ?? '';
    const pages = parsePages(label);
    if (pages.length === 0) {
      continue;
    }
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    parts.push({ label: label.replace(/\.(?=\d)/, '. '), pages });
    last = match.index + match[0].length;
  }

  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
}

function parsePages(label: string): number[] {
  const pages = new Set<number>();
  for (const [, from, to] of label.matchAll(/(\d+)(?:\s?[–-]\s?(\d+))?/g)) {
    const start = Number(from);
    const end = to === undefined ? start : Number(to);
    if (end < start || end - start > MAX_RANGE) {
      pages.add(start);
      continue;
    }
    for (let page = start; page <= end; page++) {
      pages.add(page);
    }
  }
  return [...pages].filter((page) => page > 0);
}
