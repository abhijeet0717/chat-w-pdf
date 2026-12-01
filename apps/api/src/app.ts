import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';

import { HttpError } from './http-error.ts';
import { documentsRouter, type DocumentsOptions } from './routes/documents.ts';
import { healthRouter, type HealthChecks } from './routes/health.ts';

export interface AppOptions extends DocumentsOptions {
  corsOrigin: string;
  healthChecks: HealthChecks;
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: options.corsOrigin }));

  app.use(healthRouter(options.healthChecks));
  app.use(documentsRouter(options));

  app.use((_req, _res, next) => {
    next(new HttpError(404, 'Not found.'));
  });
  app.use(errorHandler);

  return app;
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    res.status(status).json({ error: error.message });
    return;
  }

  console.error(error);
  res.status(500).json({ error: 'Internal server error.' });
};
