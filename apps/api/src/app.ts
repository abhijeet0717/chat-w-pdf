import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';

import { requireSignIn, type AuthOptions } from './auth.ts';
import { HttpError, toHttpError } from './http-error.ts';
import { chatRouter, type ChatOptions } from './routes/chat.ts';
import { documentsRouter, type DocumentsOptions } from './routes/documents.ts';
import { healthRouter, type HealthChecks } from './routes/health.ts';

export interface AppOptions extends DocumentsOptions, ChatOptions, AuthOptions {
  corsOrigin: string;
  healthChecks: HealthChecks;
  /** The build that is running, e.g. a commit SHA. */
  version: string;
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: options.corsOrigin }));

  app.use(healthRouter(options.healthChecks, options.version));
  // Every document route needs a signed-in user; health checks stay public.
  app.use('/documents', requireSignIn(options));
  app.use(documentsRouter(options));
  app.use(chatRouter(options));

  app.use((_req, _res, next) => {
    next(new HttpError(404, 'Not found.'));
  });
  app.use(errorHandler);

  return app;
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const { status, message } = toHttpError(error);
  if (status >= 500) {
    console.error(error);
  }
  res.status(status).json({ error: message });
};
