import { clerkMiddleware, getAuth } from '@clerk/express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useTestApp } from './test-helpers.ts';

const ID = '8f1a563b-2c64-4d6a-9d0e-3b1f2a4c5d6e';

/**
 * Uses Clerk's real middleware, wired as in main.ts, with keys for an instance that
 * doesn't exist. Requests without a well-formed token are rejected before Clerk is
 * ever contacted, so these tests run offline.
 */
describe('Clerk session check', () => {
  const ctx = useTestApp({
    verifySession: clerkMiddleware({
      // Encodes the made-up frontend API host "example.clerk.accounts.dev".
      publishableKey: 'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk',
      secretKey: 'sk_test_not_a_real_key',
      authorizedParties: ['http://localhost:3000'],
    }),
    getUserId: (req) => getAuth(req).userId,
    healthChecks: {},
  });

  it('rejects requests without a session token', async () => {
    const response = await request(ctx.app).get(`/documents/${ID}`);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Sign in to continue.' });
    expect(ctx.getDocumentStatus).not.toHaveBeenCalled();
  });

  it('rejects a forged session token', async () => {
    const response = await request(ctx.app)
      .get(`/documents/${ID}`)
      .set('Authorization', 'Bearer not.a.token');

    expect(response.status).toBe(401);
    expect(ctx.getDocumentStatus).not.toHaveBeenCalled();
  });

  it('leaves the health check public', async () => {
    const response = await request(ctx.app).get('/health');

    expect(response.status).toBe(200);
  });
});
