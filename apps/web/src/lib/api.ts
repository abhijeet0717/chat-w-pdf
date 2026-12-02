import type {
  ApiErrorBody,
  ChatEvent,
  ChatRequest,
  DocumentStatusResponse,
  UploadResponse,
} from '@chat-w-pdf/shared/api';

import { readEvents } from './sse.ts';

/** Where the API runs. Set NEXT_PUBLIC_API_URL when it is not on the default port. */
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'
).replace(/\/+$/, '');

/** A failed request, with a message that is safe to show to the user. */
export class ApiRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

const UNREACHABLE =
  'Can’t reach the server. Check that the API is running, then try again.';

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiRequestError(UNREACHABLE, 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as
      Partial<ApiErrorBody> | undefined;
    throw new ApiRequestError(
      response.status === 413
        ? 'This file is larger than the upload limit.'
        : (body?.error ?? `Something went wrong (error ${response.status}).`),
      response.status,
    );
  }
  return response;
}

export async function uploadDocument(file: File): Promise<UploadResponse> {
  const form = new FormData();
  form.append('file', file);
  const response = await request('/documents', { method: 'POST', body: form });
  return (await response.json()) as UploadResponse;
}

export async function getDocument(
  documentId: string,
  signal?: AbortSignal,
): Promise<DocumentStatusResponse> {
  const response = await request(
    `/documents/${encodeURIComponent(documentId)}`,
    { signal },
  );
  return (await response.json()) as DocumentStatusResponse;
}

/** Asks a question and yields the answer's events as they arrive. */
export async function* askQuestion(
  documentId: string,
  body: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const response = await request(
    `/documents/${encodeURIComponent(documentId)}/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    },
  );
  if (!response.body) {
    throw new ApiRequestError('The server sent an empty response.', 0);
  }
  try {
    for await (const { event, data } of readEvents(response.body)) {
      yield { event, data: JSON.parse(data) as unknown } as ChatEvent;
    }
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    throw new ApiRequestError(
      'The connection was interrupted before the answer finished.',
      0,
    );
  }
}
