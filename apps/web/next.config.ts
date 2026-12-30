import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * Local LAN / phone testing: browser hits same-origin `/api/v1`, Next proxies to the API.
 * Production (Netlify / Aliyun nginx) keeps its own edge proxy — only enable here in
 * `next dev`, or when `SILKY_DEV_API_PROXY` is set explicitly.
 */
function resolveDevApiProxyTarget(): string | null {
  const explicit = process.env.SILKY_DEV_API_PROXY?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  return 'http://127.0.0.1:3333';
}

const nextConfig: NextConfig = {
  transpilePackages: ['@silky/ui', '@silky/contracts', '@silky/common', '@silky/i18n'],
  reactStrictMode: true,
  // Enables smaller production images (copied from .next/standalone).
  output: 'standalone',
  // Include workspace packages when tracing the standalone server.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  // Workspace packages use NodeNext `.js` import specifiers that map to `.ts` sources.
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
    };
    return config;
  },
  async rewrites() {
    const target = resolveDevApiProxyTarget();
    if (!target) {
      return [];
    }
    return [
      {
        source: '/api/v1/:path*',
        destination: `${target}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
