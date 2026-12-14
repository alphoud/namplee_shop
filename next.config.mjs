import { withPayload } from '@payloadcms/next/withPayload'
import createNextIntlPlugin from 'next-intl/plugin'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

const isProd = process.env.NODE_ENV === 'production'

const storefrontCsp = [
  "default-src 'self'",
  "img-src 'self' data: blob: https: http://127.0.0.1:9000",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "connect-src 'self' https://challenges.cloudflare.com",
  'frame-src https://challenges.cloudflare.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const adminCsp = [
  "default-src 'self'",
  "img-src 'self' data: blob: https: http://127.0.0.1:9000",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ')

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.platform !== 'win32' || process.env.NEXT_STANDALONE === 'true'
    ? { output: 'standalone' }
    : {}),
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async headers() {
    const hsts = isProd
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
      : []

    return [
      {
        source: '/((?!admin).*)',
        headers: [
          ...hsts,
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)',
          },
          { key: 'Content-Security-Policy', value: storefrontCsp },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          ...hsts,
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: adminCsp },
        ],
      },
    ]
  },
}

export default withNextIntl(withPayload(nextConfig))
