import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useTestApp } from '../test-helpers.ts';

describe('GET /health', () => {
  describe('when every service is up', () => {
    const ctx = useTestApp({
      healthChecks: {
        valkey: () => Promise.resolve(true),
        qdrant: () => Promise.resolve(true),
      },
    });

    it('returns 200', async () => {
      const response = await request(ctx.app).get('/health');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        status: 'ok',
        version: 'test',
        services: { valkey: 'up', qdrant: 'up' },
      });
    });
  });

  describe('when a service is down or its check throws', () => {
    const ctx = useTestApp({
      healthChecks: {
        valkey: () => Promise.resolve(false),
        qdrant: () => Promise.reject(new Error('timeout')),
      },
    });

    it('returns 503 and names the failing services', async () => {
      const response = await request(ctx.app).get('/health');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        status: 'degraded',
        version: 'test',
        services: { valkey: 'down', qdrant: 'down' },
      });
    });
  });
});

describe('unknown routes', () => {
  const ctx = useTestApp();

  it('return a JSON 404', async () => {
    const response = await request(ctx.app).get('/nope');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Not found.' });
  });
});
