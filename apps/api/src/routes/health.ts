import { Router } from 'express';

/** Each check resolves to true when its service is reachable. */
export type HealthChecks = Record<string, () => Promise<boolean>>;

export function healthRouter(checks: HealthChecks): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const results = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        const up = await check().catch(() => false);
        return [name, up ? 'up' : 'down'] as const;
      }),
    );
    const healthy = results.every(([, state]) => state === 'up');

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      services: Object.fromEntries(results),
    });
  });

  return router;
}
