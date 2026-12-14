import type { MetadataRoute } from 'next'
import { listStorefrontCatalog } from '@/app/(storefront)/_lib/storefront-data'
import { getContainer } from '@/config/container'
import { getEnv } from '@/config/env'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getEnv().APP_BASE_URL.replace(/\/+$/, '')
  const now = new Date()

  const staticRoutes: MetadataRoute.Sitemap = [
    '',
    '/boutique',
    '/journal',
    '/notre-histoire',
    '/faq',
    '/livraison-retours',
    '/mentions-legales',
    '/cgv',
    '/confidentialite',
  ].map((path) => ({
    url: `${baseUrl}${path || '/'}`,
    lastModified: now,
    changeFrequency: path === '/boutique' || path === '' || path === '/journal' ? 'daily' : 'monthly',
    priority: path === '' ? 1 : path === '/boutique' ? 0.9 : path === '/journal' ? 0.8 : 0.6,
  }))

  let productRoutes: MetadataRoute.Sitemap = []
  let journalRoutes: MetadataRoute.Sitemap = []
  try {
    const products = await listStorefrontCatalog()
    productRoutes = products.map((p) => ({
      url: `${baseUrl}/produits/${p.slug}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85,
    }))

    const payload = await getContainer().getPayloadClient()
    const postsRes = await payload.find({
      collection: 'journal_posts',
      where: { status: { equals: 'published' } },
      limit: 100,
      overrideAccess: true,
    })
    journalRoutes = (postsRes.docs as unknown as Array<{ slug?: string; updatedAt?: string }>)
      .filter((d) => Boolean(d.slug))
      .map((d) => ({
        url: `${baseUrl}/journal/${d.slug}`,
        lastModified: d.updatedAt ? new Date(d.updatedAt) : now,
        changeFrequency: 'weekly',
        priority: 0.75,
      }))
  } catch {
    // Si base indisponible au build statique, renvoyer les routes statiques
  }

  return [...staticRoutes, ...productRoutes, ...journalRoutes]
}
