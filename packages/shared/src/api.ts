/**
 * The HTTP contract between the API and the web app. Types only, with no runtime
 * code or Node.js imports, so the browser bundle can import it safely through
 * `@chat-w-pdf/shared/api`.
 */

/** Every error response has this shape. The message is safe to show to users. */
export interface ApiErrorBody {
  error: string;
}

/** `POST /documents` */
export interface UploadResponse {
  documentId: string;
  status: 'queued';
}

export type DocumentStatus =
  | { status: 'queued' }
  | { status: 'processing' }
  | { status: 'ready'; chunks: number; pages?: number }
  | { status: 'failed'; error: string };

export type DocumentDetails = DocumentStatus & {
  /** File name as uploaded. Missing only for documents with incomplete records. */
  name?: string;
};

/** `GET /documents/:documentId` */
export type DocumentStatusResponse = DocumentDetails & { documentId: string };

/** One entry of `GET /documents`. */
export type DocumentSummary = DocumentStatus & {
  documentId: string;
  name: string;
  /** ISO 8601 time of the upload. */
  uploadedAt: string;
};

/** `GET /documents`: the signed-in user's documents, newest first. */
export interface DocumentListResponse {
  documents: DocumentSummary[];
}

/** An earlier message in the conversation, sent back with each question. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** `POST /documents/:documentId/chat` request body. */
export interface ChatRequest {
  question: string;
  /** Earlier messages, oldest first. */
  history?: ChatTurn[];
}

/** An excerpt of the document that an answer was based on. */
export interface ChatSource {
  page: number;
  chunkIndex: number;
  score: number;
  text: string;
}

/** Server-sent events of `POST /documents/:documentId/chat`, in order. */
export type ChatEvent =
  | { event: 'sources'; data: { sources: ChatSource[] } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: Record<string, never> }
  | { event: 'error'; data: ApiErrorBody };
