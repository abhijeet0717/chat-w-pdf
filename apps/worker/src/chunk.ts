export interface Chunk {
  /** 1-based page number the chunk comes from. */
  page: number;
  /** Position of the chunk within the whole document, starting at 0. */
  index: number;
  text: string;
}

export interface ChunkOptions {
  /** Maximum chunk length in characters. */
  size: number;
  /** Characters repeated between consecutive chunks of a page, so no sentence is cut off from its context. */
  overlap: number;
}

const DEFAULTS: ChunkOptions = { size: 1000, overlap: 200 };

/**
 * Splits each page's text into overlapping chunks. Chunks never span pages, so each
 * one can be cited by page. Breaks prefer sentence ends, then whitespace.
 */
export function chunkPages(
  pages: readonly string[],
  options: Partial<ChunkOptions> = {},
): Chunk[] {
  const { size, overlap } = { ...DEFAULTS, ...options };
  if (overlap >= size) {
    throw new RangeError('overlap must be smaller than size');
  }

  const chunks: Chunk[] = [];
  pages.forEach((pageText, pageIndex) => {
    for (const text of splitText(normalize(pageText), size, overlap)) {
      chunks.push({ page: pageIndex + 1, index: chunks.length, text });
    }
  });
  return chunks;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function splitText(text: string, size: number, overlap: number): string[] {
  const pieces: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      end = findBreak(text, start + Math.floor(size / 2), end);
    }
    pieces.push(text.slice(start, end).trim());
    if (end >= text.length) {
      break;
    }

    // Step back by the overlap, then forward to the next word so chunks never start mid-word.
    let next = Math.max(end - overlap, start + 1);
    if (next > 0 && text[next - 1] !== ' ') {
      const space = text.indexOf(' ', next);
      next = space === -1 || space >= end ? end : space + 1;
    }
    start = next;
  }

  return pieces.filter((piece) => piece.length > 0);
}

/** Last sentence end, else last space, within [min, max]; max if neither exists. */
function findBreak(text: string, min: number, max: number): number {
  const window = text.slice(min, max);
  const sentenceEnd = Math.max(
    window.lastIndexOf('. '),
    window.lastIndexOf('? '),
    window.lastIndexOf('! '),
  );
  if (sentenceEnd !== -1) {
    return min + sentenceEnd + 1;
  }
  const space = window.lastIndexOf(' ');
  return space === -1 ? max : min + space;
}
