import { ApiError } from '@google/genai';
import multer from 'multer';

import { GeminiTimeoutError } from './gemini.ts';

/** An error whose message is safe to send to the client. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/**
 * Maps any error to a status and a message that is safe to show to the client.
 * Unexpected errors become a generic 500 so internal details never leak.
 */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof multer.MulterError) {
    return new HttpError(
      error.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
      error.message,
    );
  }
  if (isClientError(error)) {
    // express.json() errors, e.g. malformed JSON or a body over the size limit.
    return new HttpError(error.status, error.message);
  }
  if (error instanceof GeminiTimeoutError) {
    return new HttpError(
      504,
      'The AI service took too long to respond. Try again in a moment.',
    );
  }
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return new HttpError(
        429,
        'The AI service is rate limited. Try again in a minute.',
      );
    }
    if (error.status >= 500) {
      // Usually Gemini overload ("high demand"), which passes on its own.
      return new HttpError(
        503,
        'The AI service is busy right now. Try again in a moment.',
      );
    }
    // Configuration problems such as an invalid key or unknown model.
    return new HttpError(502, 'The AI service failed to respond.');
  }
  return new HttpError(500, 'Internal server error.');
}

/** body-parser marks errors whose message is safe to expose. */
function isClientError(
  error: unknown,
): error is Error & { status: number; expose: true } {
  return (
    error instanceof Error &&
    'expose' in error &&
    error.expose === true &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  );
}
