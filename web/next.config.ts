import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function createNextConfig(phase: string): NextConfig {
  const internalApi = process.env.INTERNAL_API_URL;
  return {
    devIndicators: false,
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    ...(internalApi && {
      experimental: { middlewareClientMaxBodySize: '12mb' },
      async rewrites() {
        return [{ source: '/api/:path*', destination: `${internalApi}/:path*` }];
      },
    }),
  };
}
