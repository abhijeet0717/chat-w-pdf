import { qdrantEnv, storageEnv, valkeyEnv } from '@chat-w-pdf/shared';
import { z } from 'zod';

export const apiEnv = z.object({
  ...valkeyEnv.shape,
  ...qdrantEnv.shape,
  ...storageEnv.shape,
  API_PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  /** Origin of the web app, allowed to call the API from the browser. */
  CORS_ORIGIN: z.url().default('http://localhost:3000'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(20),
});

export type ApiEnv = z.output<typeof apiEnv>;
