import type {
  ApiErrorBody,
  ChatEvent,
  ChatRequest,
  DocumentListResponse,
  DocumentStatusResponse,
  UploadResponse,
} from '@chat-w-pdf/shared/api';
import { getToken } from '@clerk/nextjs';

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

/** The signed-in user's session token, which the API requires on every request. */
async function sessionToken(): Promise<string | null> {
  try {
    // Clerk keeps the short-lived token fresh and caches it between calls.
    return await getToken();
  } catch {
    throw new ApiRequestError(
      'Can’t reach the sign-in service. Check your connection, then try again.',
      0,
    );
  }
}

async function request(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await sessionToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiRequestError(UNREACHABLE, 0);
  }
  if (!response.ok) {
    throw errorResponse(
      response.status,
      await response.json().catch(() => undefined),
    );
  }
  return response;
}

function errorResponse(status: number, body: unknown): ApiRequestError {
  const message = (body as Partial<ApiErrorBody> | null | undefined)?.error;
  return new ApiRequestError(
    status === 413
      ? 'This file is larger than the upload limit.'
      : (message ?? `Something went wrong (error ${status}).`),
    status,
  );
}

/**
 * Uploads a PDF. Uses XMLHttpRequest rather than fetch, because only it reports
 * upload progress: `onProgress` receives the fraction sent, from 0 to 1.
 */
export async function uploadDocument(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<UploadResponse> {
  const token = await sessionToken();
  const form = new FormData();
  form.append('file', file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/documents`);
    xhr.responseType = 'json';
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress?.(event.loaded / event.total);
      }
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.response as UploadResponse);
      } else {
        reject(errorResponse(xhr.status, xhr.response));
      }
    });
    xhr.addEventListener('error', () => {
      reject(new ApiRequestError(UNREACHABLE, 0));
    });
    xhr.send(form);
  });
}

/** Deletes a document with its stored pages and file. */
export async function deleteDocument(documentId: string): Promise<void> {
  await request(`/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE',
  });
}

/** The signed-in user's documents, newest first. */
export async function listDocuments(
  signal?: AbortSignal,
): Promise<DocumentListResponse> {
  const response = await request('/documents', { signal });
  return (await response.json()) as DocumentListResponse;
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
