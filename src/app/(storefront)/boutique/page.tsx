import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { ProductCard } from '@/components/storefront/ProductCard'
import { listStorefrontCatalog } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Boutique',
  description:
    'Découvrez nos chantillys de karité artisanales préparées à Dakar. Livraison à Dakar et Thiès.',
}

const FOR_WHOM_OPTIONS = [
  { value: 'corps', label: 'Corps' },
  { value: 'cheveux', label: 'Cheveux' },
  { value: 'mains_pieds', label: 'Mains & pieds' },
  { value: 'toute_la_famille', label: 'Toute la famille' },
]

const NEED_OPTIONS = [
  { value: 'hydratation', label: 'Hydratation' },
  { value: 'nutrition', label: 'Nutrition' },
  { value: 'peaux_rugueuses', label: 'Peaux rugueuses' },
  { value: 'imperfections', label: 'Imperfections' },
  { value: 'cheveux_secs', label: 'Cheveux secs' },
  { value: 'parfum', label: 'Parfum' },
]

function buildFilterHref(forWhom?: string, need?: string): string {
  const params = new URLSearchParams()
  if (forWhom) params.set('pourQui', forWhom)
  if (need) params.set('besoin', need)
  const qs = params.toString()
  return qs ? `/boutique?${qs}` : '/boutique'
}

export default async function BoutiquePage({
  searchParams,
}: {
  searchParams: Promise<{ pourQui?: string; besoin?: string }>
}) {
  const sp = await searchParams
  const forWhom = sp.pourQui || undefined
  const need = sp.besoin || undefined

  const [t, products] = await Promise.all([
    getTranslations('shop'),
    listStorefrontCatalog({ forWhom, need }),
  ])

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-14">
      <div className="max-w-2xl">
        <h1 className="font-display text-4xl text-[var(--color-aubergine)] md:text-5xl">
          {t('title')}
        </h1>
        <p className="mt-3 text-base text-[var(--color-encre-douce)]">{t('subtitle')}</p>
      </div>

      {/* Filtres chips (§10.1 & §14.6) */}
      <div className="mt-8 space-y-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 text-xs font-medium uppercase tracking-wider text-[var(--color-encre-douce)]">
            {t('filterForWhom')}
          </span>
          <Link
            href={buildFilterHref(undefined, need)}
            className={`rounded-full px-3.5 py-1.5 text-sm ${
              !forWhom
                ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                : 'border border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
            }`}
          >
            {t('filterAll')}
          </Link>
          {FOR_WHOM_OPTIONS.map((opt) => (
            <Link
              key={opt.value}
              href={buildFilterHref(forWhom === opt.value ? undefined : opt.value, need)}
              className={`rounded-full px-3.5 py-1.5 text-sm ${
                forWhom === opt.value
                  ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
              }`}
            >
              {opt.label}
            </Link>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 text-xs font-medium uppercase tracking-wider text-[var(--color-encre-douce)]">
            {t('filterNeed')}
          </span>
          <Link
            href={buildFilterHref(forWhom, undefined)}
            className={`rounded-full px-3.5 py-1.5 text-sm ${
              !need
                ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                : 'border border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
            }`}
          >
            {t('filterAll')}
          </Link>
          {NEED_OPTIONS.map((opt) => (
            <Link
              key={opt.value}
              href={buildFilterHref(forWhom, need === opt.value ? undefined : opt.value)}
              className={`rounded-full px-3.5 py-1.5 text-sm ${
                need === opt.value
                  ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
              }`}
            >
              {opt.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between text-sm text-[var(--color-encre-douce)]">
        <p>{t('countLabel', { count: products.length })}</p>
        {(forWhom || need) && (
          <Link href="/boutique" className="text-[var(--color-aubergine)] underline">
            {t('resetFilters')}
          </Link>
        )}
      </div>

      {products.length === 0 ? (
        <div className="mt-8 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-10 text-center">
          <p className="text-base text-[var(--color-encre-douce)]">{t('emptyFiltered')}</p>
          <Link
            href="/boutique"
            className="touch-target mt-4 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
          >
            {t('resetFilters')}
          </Link>
        </div>
      ) : (
        <div
          data-testid="catalog-grid"
          className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6"
        >
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  )
}
