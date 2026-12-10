import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: [
    '@silky/ui',
    '@silky/contracts',
    '@silky/common',
    '@silky/i18n',
  ],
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
};

export default nextConfig;
