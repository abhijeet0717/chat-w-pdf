import {
  geminiEnv,
  objectStorageEnv,
  qdrantEnv,
  valkeyEnv,
} from '@chat-w-pdf/shared';
import { z } from 'zod';

export const apiEnv = z.object({
  ...geminiEnv.shape,
  ...valkeyEnv.shape,
  ...qdrantEnv.shape,
  ...objectStorageEnv.shape,
  /** Clerk keys from the dashboard (Configure → API keys). The web app reads them too. */
  CLERK_PUBLISHABLE_KEY: z.string().startsWith('pk_'),
  CLERK_SECRET_KEY: z.string().startsWith('sk_'),
  /** Model that writes answers. Changing it needs no re-ingestion. */
  GEMINI_CHAT_MODEL: z.string().min(1).default('gemini-3.8-flash'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  /** Origin of the web app, allowed to call the API from the browser. */
  CORS_ORIGIN: z.url().default('http://localhost:3000'),
  /** Set by the Docker image to the commit it was built from. */
  APP_VERSION: z.string().min(1).default('dev'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(20),
});

export type ApiEnv = z.output<typeof apiEnv>;
