import type { ChatEvent } from '@chat-w-pdf/shared/api';
import express, { Router, type Response } from 'express';
import { z } from 'zod';

import type { AnswerQuestion } from '../gemini.ts';
import { signedInUserId } from '../auth.ts';
import { HttpError, toHttpError } from '../http-error.ts';
import type { RetrievedChunk } from '../prompt.ts';
import { parseDocumentId } from './documents.ts';

export interface ChatOptions {
  /**
   * Finds the chunks of a document most relevant to the question. Finds nothing when
   * the document belongs to another user.
   */
  retrieveChunks: (
    documentId: string,
    userId: string,
    question: string,
  ) => Promise<RetrievedChunk[]>;
  answerQuestion: AnswerQuestion;
  /** Receives one line per answered question, with timings. */
  log?: (message: string) => void;
}

const chatRequestSchema = z.object({
  question: z.string().trim().min(1).max(2_000),
  /** Earlier messages of the conversation, oldest first, so follow-up questions work. */
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().min(1).max(20_000),
      }),
    )
    .max(20)
    .default([]),
});

export function chatRouter({
  retrieveChunks,
  answerQuestion,
  log = () => undefined,
}: ChatOptions): Router {
  const router = Router();

  /**
   * Answers a question about one document as a stream of server-sent events:
   * `sources` (the excerpts used), then `delta` events with the answer text, then
   * `done`. Errors before the stream starts are normal JSON error responses; errors
   * after it started arrive as an `error` event.
   */
  router.post(
    '/documents/:documentId/chat',
    express.json({ limit: '500kb' }),
    async (req, res) => {
      const documentId = parseDocumentId(req.params.documentId);
      const parsed = chatRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          `Invalid request: ${parsed.error.issues
            .map(
              (issue) => `${issue.path.join('.') || 'body'} ${issue.message}`,
            )
            .join('; ')}`,
        );
      }
      const { question, history } = parsed.data;
      const started = performance.now();
      const elapsed = () =>
        `${((performance.now() - started) / 1000).toFixed(1)}s`;

      // Stop generating (and paying for) an answer nobody is reading.
      const controller = new AbortController();
      res.on('close', () => {
        controller.abort();
      });

      const chunks = await retrieveChunks(
        documentId,
        signedInUserId(res),
        question,
      );
      if (chunks.length === 0) {
        throw new HttpError(
          404,
          'This document has no searchable content. Check that it finished processing.',
        );
      }

      let answer: AsyncIterable<string>;
      try {
        answer = await answerQuestion(
          { question, history, chunks },
          controller.signal,
        );
      } catch (error) {
        if (controller.signal.aborted) {
          log(`Chat ${documentId}: client disconnected after ${elapsed()}`);
          return;
        }
        throw error;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        // Stops reverse proxies such as nginx from buffering the stream.
        'X-Accel-Buffering': 'no',
      });
      sendEvent(res, 'sources', {
        sources: chunks.map(({ page, chunkIndex, score, text }) => ({
          page,
          chunkIndex,
          score,
          text,
        })),
      });

      try {
        let firstText: string | undefined;
        for await (const text of answer) {
          firstText ??= elapsed();
          sendEvent(res, 'delta', { text });
        }
        if (firstText) {
          sendEvent(res, 'done', {});
          log(
            `Chat ${documentId}: answered in ${elapsed()} (first words after ${firstText})`,
          );
        } else {
          sendEvent(res, 'error', {
            error:
              'The AI service returned no answer. Try rephrasing the question.',
          });
        }
      } catch (error) {
        if (controller.signal.aborted) {
          log(`Chat ${documentId}: client disconnected after ${elapsed()}`);
        } else {
          const { status, message } = toHttpError(error);
          if (status >= 500) {
            console.error(error);
          }
          sendEvent(res, 'error', { error: message });
        }
      }
      res.end();
    },
  );

  return router;
}

function sendEvent<E extends ChatEvent['event']>(
  res: Response,
  event: E,
  data: Extract<ChatEvent, { event: E }>['data'],
): void {
  // JSON keeps each payload on one line, as the event-stream format requires.
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
