import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't generate an AGENTS.md for AI coding agents on every `next dev`.
  agentRules: false,
};

export default nextConfig;
