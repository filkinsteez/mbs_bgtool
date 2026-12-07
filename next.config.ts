import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ['playwright-core', '@sparticuz/chromium'],
  outputFileTracingIncludes: {
    '/mcp': ['./node_modules/@sparticuz/chromium/bin/**/*', './node_modules/playwright-core/**/*'],
    '/api/mcp': ['./node_modules/@sparticuz/chromium/bin/**/*', './node_modules/playwright-core/**/*'],
  },
}

export default nextConfig
