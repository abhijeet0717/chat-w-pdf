import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

import type { NextConfig } from 'next';

/**
 * The web app and the API share the repository's root .env. Of its variables, the
 * web app only takes Clerk's two keys, so other secrets stay out of this process.
 * Variables already set in the environment take precedence.
 */
const rootEnvFile = resolve(import.meta.dirname, '../../.env');
if (existsSync(rootEnvFile)) {
  const rootEnv = parseEnv(readFileSync(rootEnvFile, 'utf8'));
  const keys = {
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: rootEnv.CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: rootEnv.CLERK_SECRET_KEY,
  };
  for (const [name, value] of Object.entries(keys)) {
    if (value && !process.env[name]) {
      process.env[name] = value;
    }
  }
}

// Without keys, Clerk would create a temporary instance that the API doesn't trust.
// Fail with Clerk's "missing publishable key" error instead.
process.env.NEXT_PUBLIC_CLERK_KEYLESS_DISABLED = '1';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't generate an AGENTS.md for AI coding agents on every `next dev`.
  agentRules: false,
};

export default nextConfig;
