import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import React from 'react'
import { getContainer } from '@/config/container'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Le Journal',
  description:
    "Carnets d'ingrédients, rituels de soin et coulisses de notre atelier de chantilly de karité à Dakar.",
}

interface JournalPostListItem {
  readonly id: string
  readonly slug: string
  readonly title: string
  readonly excerpt: string
  readonly category: 'ingredients' | 'rituels' | 'atelier'
  readonly readingMinutes: number
  readonly publishedAt: string | null
}

async function listPublishedPosts(locale: 'fr' | 'wo'): Promise<JournalPostListItem[]> {
  try {
    const payload = await getContainer().getPayloadClient()
    const res = await payload.find({
      collection: 'journal_posts',
      locale,
      fallbackLocale: 'fr',
      where: { status: { equals: 'published' } },
      sort: '-published_at',
      limit: 50,
      overrideAccess: true,
    })
    return (res.docs as unknown as Array<Record<string, unknown>>).map((doc) => ({
      id: String(doc.id),
      slug: String(doc.slug ?? ''),
      title: String(doc.title ?? ''),
      excerpt: String(doc.excerpt ?? ''),
      category: (doc.category as JournalPostListItem['category']) ?? 'ingredients',
      readingMinutes: typeof doc.reading_minutes === 'number' ? doc.reading_minutes : 3,
      publishedAt: typeof doc.published_at === 'string' ? doc.published_at : null,
    }))
  } catch {
    return []
  }
}

export default async function JournalIndexPage() {
  const [t, locale] = await Promise.all([getTranslations('journal'), getLocale()])
  const posts = await listPublishedPosts(locale === 'wo' ? 'wo' : 'fr')

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 md:px-6 md:py-16 space-y-10">
      <header className="max-w-2xl space-y-3 border-b border-[var(--color-fil-or)] pb-8">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--color-encre-douce)]">
          {t('eyebrow')}
        </p>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)] md:text-5xl">
          {t('title')}
        </h1>
        <p className="text-base leading-relaxed text-[var(--color-encre-douce)]">
          {t('subtitle')}
        </p>
      </header>

      {posts.length === 0 ? (
        <p className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-6 text-sm text-[var(--color-encre-douce)]">
          {t('empty')}
        </p>
      ) : (
        <div className="grid gap-8 md:grid-cols-2">
          {posts.map((post, idx) => (
            <article
              key={post.id}
              data-testid={`journal-card-${post.slug}`}
              className="flex flex-col justify-between rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-6 transition-colors hover:border-[var(--color-aubergine)]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--color-encre-douce)]">
                  <span className="font-display text-sm text-[var(--color-aubergine)]">
                    N°{String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="badge-parallelogram bg-[var(--color-karite)] px-2.5 py-0.5 text-[11px] uppercase tracking-wider text-[var(--color-aubergine)]">
                    <span>{t(`categories.${post.category}` as never)}</span>
                  </span>
                </div>
                <h2 className="font-display text-2xl leading-snug text-[var(--color-aubergine)]">
                  <Link href={`/journal/${post.slug}`} className="hover:underline">
                    {post.title}
                  </Link>
                </h2>
                <p className="text-sm leading-relaxed text-[var(--color-encre-douce)]">
                  {post.excerpt}
                </p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[var(--color-pierre)] pt-4 text-xs text-[var(--color-encre-douce)]">
                <span>{t('readingTime', { minutes: post.readingMinutes })}</span>
                <Link
                  href={`/journal/${post.slug}`}
                  className="font-medium text-[var(--color-aubergine)] underline"
                >
                  {t('readMore')} →
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
