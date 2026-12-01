import { extractText, getDocumentProxy } from 'unpdf';

/** Returns the text of each page, in order. Pages without a text layer come back empty. */
export async function extractPages(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data);
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    return text;
  } finally {
    // Frees pdf.js resources; the document proxy itself has no destroy() in these typings.
    await pdf.loadingTask.destroy();
  }
}
