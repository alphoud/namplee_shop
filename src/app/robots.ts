import type { MetadataRoute } from 'next'
import { getEnv } from '@/config/env'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getEnv().APP_BASE_URL.replace(/\/+$/, '')
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/api', '/commande', '/compte', '/c/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
