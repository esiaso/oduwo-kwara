import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const apiUrl = process.env.API_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  poweredByHeader: false,
  // Checking or importing a large spreadsheet can take longer than the usual 30 seconds.
  experimental: { proxyTimeout: 300_000 },
  // The browser only ever talks to this site. API calls are passed on from here.
  rewrites: async () => [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }],
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      ],
    },
  ],
};

export default config;
