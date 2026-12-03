import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@silky/ui', '@silky/contracts', '@silky/common'],
  reactStrictMode: true,
  // Enables smaller production images (copied from .next/standalone).
  output: 'standalone',
  // Include workspace packages when tracing the standalone server.
  outputFileTracingRoot: path.join(__dirname, '../..'),
};

export default nextConfig;
