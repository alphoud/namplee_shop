'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from './CartProvider'
import { ParallelogramBadge, PriceTag } from './ParallelogramBadge'
import { ProductVisualPlaceholder } from './ProductVisualPlaceholder'

export interface StorefrontProductCardItem {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly tagline: string
  readonly isNew: boolean
  readonly defaultVariantId: string | null
  readonly formatLabel: string | null
  readonly priceFormatted: string | null
  readonly packaging?: string
  readonly primaryImageUrl: string | null
  readonly primaryImageAlt: string | null
  readonly availability: 'in_stock' | 'low_stock' | 'out_of_stock'
  readonly available: number
}

export function ProductCard({
  product,
  indexLabel,
}: {
  readonly product: StorefrontProductCardItem
  readonly indexLabel?: string
}) {
  const t = useTranslations('shop')
  const { setItemQuantity } = useCart()
  const [adding, setAdding] = useState(false)

  const isOutOfStock = product.availability === 'out_of_stock' || !product.defaultVariantId

  async function handleQuickAdd() {
    if (!product.defaultVariantId || isOutOfStock) return
    setAdding(true)
    await setItemQuantity(product.defaultVariantId, 1, { openDrawer: true })
    setAdding(false)
  }

  return (
    <article
      data-testid={`product-card-${product.slug}`}
      data-availability={product.availability}
      className="group flex flex-col justify-between rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-3 transition-colors hover:border-[var(--color-aubergine)]"
    >
      <div>
        {indexLabel && (
          <p className="mb-2 text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
            {indexLabel}
          </p>
        )}

        <Link href={`/produits/${product.slug}`} className="relative block overflow-hidden rounded-[6px]">
          {product.primaryImageUrl ? (
            <img
              src={product.primaryImageUrl}
              alt={product.primaryImageAlt || product.name}
              className={`aspect-[4/5] w-full rounded-[6px] object-cover transition-transform duration-200 group-hover:scale-[1.02] ${isOutOfStock ? 'saturate-[0.7] opacity-85' : ''}`}
            />
          ) : (
            <ProductVisualPlaceholder
              productName={product.name}
              packaging={product.packaging}
              desaturated={isOutOfStock}
            />
          )}

          <div className="absolute left-3 top-3 flex flex-wrap gap-2">
            {product.isNew && !isOutOfStock && (
              <ParallelogramBadge tone="new">{t('badgeNew')}</ParallelogramBadge>
            )}
            {isOutOfStock && (
              <ParallelogramBadge tone="out_of_stock">{t('badgeOutOfStock')}</ParallelogramBadge>
            )}
            {product.availability === 'low_stock' && product.available > 0 && (
              <ParallelogramBadge tone="low_stock">
                {t('badgeLowStock', { count: product.available })}
              </ParallelogramBadge>
            )}
          </div>
        </Link>

        <div className="mt-4 space-y-1.5">
          <Link href={`/produits/${product.slug}`} className="block">
            <h3 className="font-display text-xl leading-snug text-[var(--color-encre)] group-hover:text-[var(--color-aubergine)]">
              {product.name}
            </h3>
          </Link>
          <p className="line-clamp-2 text-sm text-[var(--color-encre-douce)]">{product.tagline}</p>
        </div>
      </div>

      <div className="mt-4 border-t border-[var(--color-pierre)] pt-3">
        <div className="flex items-baseline justify-between gap-2">
          {product.priceFormatted ? (
            <PriceTag formattedPrice={product.priceFormatted} size="md" />
          ) : (
            <span className="text-sm text-[var(--color-encre-douce)]">—</span>
          )}
          {product.formatLabel && (
            <span className="text-xs text-[var(--color-encre-douce)]">{product.formatLabel}</span>
          )}
        </div>

        <div className="mt-3">
          {isOutOfStock ? (
            <Link
              href={`/produits/${product.slug}#me-prevenir`}
              className="touch-target flex w-full items-center justify-center rounded-[4px] border border-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-aubergine)] hover:bg-[var(--color-lin)]"
            >
              {t('notifyMe')}
            </Link>
          ) : (
            <button
              type="button"
              disabled={adding}
              onClick={() => void handleQuickAdd()}
              data-testid={`quick-add-${product.slug}`}
              className="touch-target flex w-full items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {adding ? t('adding') : t('quickAdd')}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
