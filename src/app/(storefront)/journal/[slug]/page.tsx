import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import React from 'react'
import { ProductCard } from '@/components/storefront/ProductCard'
import { getContainer } from '@/config/container'
import { getEnv } from '@/config/env'
import { listStorefrontCatalog } from '../../_lib/storefront-data'

export const dynamic = 'force-dynamic'

interface JournalPostDetail {
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly excerpt: string
  readonly body: string
  readonly category: 'ingredients' | 'rituels' | 'atelier'
  readonly readingMinutes: number
  readonly publishedAt: string | null
  readonly updatedAt: string | null
  readonly relatedProductIds: ReadonlyArray<string>
  readonly seoTitle: string | null
  readonly seoDescription: string | null
}

async function getPublishedPost(
  slug: string,
  locale: 'fr' | 'wo',
): Promise<JournalPostDetail | null> {
  try {
    const payload = await getContainer().getPayloadClient()
    const res = await payload.find({
      collection: 'journal_posts',
      locale,
      fallbackLocale: 'fr',
      where: {
        and: [{ slug: { equals: slug } }, { status: { equals: 'published' } }],
      },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    })
    const doc = res.docs[0] as unknown as Record<string, unknown> | undefined
    if (!doc) return null

    const seo = (doc.seo as Record<string, unknown> | undefined) ?? {}
    const relatedRaw = Array.isArray(doc.related_products) ? doc.related_products : []
    const relatedProductIds = relatedRaw
      .map((item) => (typeof item === 'string' ? item : String((item as { id?: string }).id ?? '')))
      .filter(Boolean)

    return {
      id: String(doc.id),
      slug: String(doc.slug ?? ''),
      title: String(doc.title ?? ''),
      excerpt: String(doc.excerpt ?? ''),
      body: String(doc.body ?? ''),
      category: (doc.category as JournalPostDetail['category']) ?? 'ingredients',
      readingMinutes: typeof doc.reading_minutes === 'number' ? doc.reading_minutes : 3,
      publishedAt: typeof doc.published_at === 'string' ? doc.published_at : null,
      updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : null,
      relatedProductIds,
      seoTitle: typeof seo.title === 'string' && seo.title ? seo.title : null,
      seoDescription:
        typeof seo.description === 'string' && seo.description ? seo.description : null,
    }
  } catch {
    return null
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const post = await getPublishedPost(slug, 'fr')
  if (!post) return { title: 'Article introuvable' }
  return {
    title: post.seoTitle ?? post.title,
    description: post.seoDescription ?? post.excerpt,
    openGraph: {
      type: 'article',
      title: post.seoTitle ?? `${post.title} · Namp'lee`,
      description: post.seoDescription ?? post.excerpt,
      publishedTime: post.publishedAt ?? undefined,
    },
  }
}

export default async function JournalArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const [{ slug }, t, locale, catalog] = await Promise.all([
    params,
    getTranslations('journal'),
    getLocale(),
    listStorefrontCatalog().catch(() => []),
  ])

  const post = await getPublishedPost(slug, locale === 'wo' ? 'wo' : 'fr')
  if (!post) {
    notFound()
  }

  const baseUrl = getEnv().APP_BASE_URL.replace(/\/+$/, '')
  const paragraphs = post.body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  const relatedProducts =
    post.relatedProductIds.length > 0
      ? catalog.filter((p) => post.relatedProductIds.includes(p.id))
      : catalog.slice(0, 2)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${baseUrl}/` },
          { '@type': 'ListItem', position: 2, name: t('title'), item: `${baseUrl}/journal` },
          {
            '@type': 'ListItem',
            position: 3,
            name: post.title,
            item: `${baseUrl}/journal/${post.slug}`,
          },
        ],
      },
      {
        '@type': 'Article',
        headline: post.title,
        description: post.excerpt,
        datePublished: post.publishedAt ?? undefined,
        dateModified: post.updatedAt ?? post.publishedAt ?? undefined,
        author: { '@type': 'Organization', name: "Namp'lee" },
        publisher: { '@type': 'Organization', name: "Namp'lee" },
        mainEntityOfPage: `${baseUrl}/journal/${post.slug}`,
      },
    ],
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14 space-y-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <article className="mx-auto max-w-2xl space-y-8">
        <div className="space-y-4 border-b border-[var(--color-fil-or)] pb-6">
          <Link
            href="/journal"
            className="text-xs font-medium text-[var(--color-aubergine)] underline"
          >
            ← {t('backToJournal')}
          </Link>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-encre-douce)]">
            <span className="badge-parallelogram bg-[var(--color-lin)] px-2.5 py-0.5 uppercase tracking-wider text-[var(--color-aubergine)]">
              <span>{t(`categories.${post.category}` as never)}</span>
            </span>
            <span>{t('readingTime', { minutes: post.readingMinutes })}</span>
            {post.publishedAt && (
              <time dateTime={post.publishedAt}>
                {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'long' }).format(
                  new Date(post.publishedAt),
                )}
              </time>
            )}
          </div>
          <h1
            data-testid="journal-article-title"
            className="font-display text-3xl leading-tight text-[var(--color-aubergine)] md:text-4xl"
          >
            {post.title}
          </h1>
          <p className="text-base leading-relaxed text-[var(--color-encre-douce)]">
            {post.excerpt}
          </p>
        </div>

        <div className="space-y-5 text-[16px] leading-8 text-[var(--color-encre)]">
          {paragraphs.map((para, idx) => (
            <p key={idx}>{para}</p>
          ))}
        </div>
      </article>

      {relatedProducts.length > 0 && (
        <section className="border-t border-[var(--color-pierre)] pt-10 space-y-5">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('relatedProductsTitle')}
          </h2>
          <div className="grid gap-6 md:grid-cols-2">
            {relatedProducts.map((product, idx) => (
              <ProductCard key={product.id} product={product} indexLabel={`N°${idx + 1}`} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
