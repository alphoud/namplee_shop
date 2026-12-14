import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { ProductCard } from '@/components/storefront/ProductCard'
import { ProductPurchaseIsland } from '@/components/storefront/ProductPurchaseIsland'
import { ProductVisualPlaceholder } from '@/components/storefront/ProductVisualPlaceholder'
import { getContainer } from '@/config/container'
import { getEnv } from '@/config/env'
import {
  getStorefrontProductDetail,
  listActiveKbArticles,
  listStorefrontCatalog,
} from '../../_lib/storefront-data'

export const dynamic = 'force-dynamic'

const FOR_WHOM_LABELS: Record<string, string> = {
  corps: 'Corps',
  cheveux: 'Cheveux',
  mains_pieds: 'Mains & pieds',
  toute_la_famille: 'Toute la famille',
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const product = await getStorefrontProductDetail(slug)
  if (!product || product.status === 'archived') {
    return { title: 'Soin introuvable' }
  }
  return {
    title: product.name,
    description: product.shortDescription || product.tagline,
    openGraph: {
      title: `${product.name} · Namp'lee`,
      description: product.shortDescription || product.tagline,
      images: product.images[0]?.url ? [{ url: product.images[0].url }] : undefined,
    },
  }
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const [t, tReviews, product, allProducts, kbArticles] = await Promise.all([
    getTranslations('product'),
    getTranslations('reviews'),
    getStorefrontProductDetail(slug),
    listStorefrontCatalog().catch(() => []),
    listActiveKbArticles().catch(() => []),
  ])

  if (!product) {
    notFound()
  }
  if (product.status === 'archived') {
    permanentRedirect('/boutique')
  }

  const reviewsSummary = await getContainer()
    .reviewService.getPublishedReviewsSummary(product.id)
    .catch(() => ({ reviews: [], publishedCount: 0, averageRating: null }))

  const related = allProducts.filter((p) => p.slug !== product.slug).slice(0, 3)
  const baseUrl = getEnv().APP_BASE_URL.replace(/\/+$/, '')
  const primaryVariant = product.variants.find((v) => v.isDefault) ?? product.variants[0]
  const anyInStock = product.variants.some((v) => v.available > 0)

  // 19. JSON-LD Product + Offer + BreadcrumbList (§10.2 & §15.2)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: t('breadcrumbHome'), item: `${baseUrl}/` },
          { '@type': 'ListItem', position: 2, name: t('breadcrumbShop'), item: `${baseUrl}/boutique` },
          {
            '@type': 'ListItem',
            position: 3,
            name: product.name,
            item: `${baseUrl}/produits/${product.slug}`,
          },
        ],
      },
      {
        '@type': 'Product',
        name: product.name,
        description: product.shortDescription || product.description,
        sku: primaryVariant?.sku,
        image: product.images.map((i) => i.url),
        brand: { '@type': 'Brand', name: "Namp'lee" },
        ...(reviewsSummary.publishedCount >= 1 && reviewsSummary.averageRating !== null
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: reviewsSummary.averageRating,
                reviewCount: reviewsSummary.publishedCount,
              },
            }
          : {}),
        ...(primaryVariant
          ? {
              offers: {
                '@type': 'Offer',
                url: `${baseUrl}/produits/${product.slug}`,
                priceCurrency: 'XOF',
                price: primaryVariant.priceXof,
                availability: anyInStock
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
                itemCondition: 'https://schema.org/NewCondition',
              },
            }
          : {}),
      },
    ],
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 pb-28 md:px-6 md:py-12 md:pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* 1. Fil d'Ariane discret */}
      <nav aria-label="Fil d'Ariane" className="mb-6 text-sm text-[var(--color-encre-douce)]">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/" className="hover:underline">
              {t('breadcrumbHome')}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/boutique" className="hover:underline">
              {t('breadcrumbShop')}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li className="text-[var(--color-encre)]" aria-current="page">
            {product.name}
          </li>
        </ol>
      </nav>

      {/* Blocs 2 à 7 : Galerie 4:5 + Infos achat */}
      <div className="grid gap-10 md:grid-cols-12">
        <div className="md:col-span-6 space-y-3">
          {product.images.length > 0 ? (
            <div className="space-y-3">
              <img
                src={product.images[0]!.url}
                alt={product.images[0]!.alt}
                className="aspect-[4/5] w-full rounded-[6px] border border-[var(--color-pierre)] object-cover"
              />
              {product.images.length > 1 && (
                <div className="grid grid-cols-4 gap-2">
                  {product.images.slice(1).map((img, i) => (
                    <img
                      key={`${img.url}-${i}`}
                      src={img.url}
                      alt={img.alt}
                      className="aspect-square w-full rounded-[4px] border border-[var(--color-pierre)] object-cover"
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <ProductVisualPlaceholder
              productName={product.name}
              packaging={primaryVariant?.packaging}
              desaturated={!anyInStock}
            />
          )}
        </div>

        <div className="space-y-6 md:col-span-6">
          <div>
            <h1 className="font-display text-3xl leading-tight text-[var(--color-aubergine)] md:text-5xl">
              {product.name}
            </h1>
            {product.tagline && (
              <p className="mt-3 text-lg text-[var(--color-encre-douce)]">{product.tagline}</p>
            )}
          </div>

          <ProductPurchaseIsland
            isNew={product.isNew}
            variants={product.variants.map((v) => ({
              id: v.id,
              formatLabel: v.formatLabel,
              priceFormatted: v.priceFormatted,
              compareAtFormatted: v.compareAtFormatted,
              availability: v.availability,
              available: v.available,
            }))}
          />

          {/* 8. Pour qui */}
          {product.forWhom.length > 0 && (
            <div className="border-t border-[var(--color-pierre)] pt-5">
              <h2 className="text-xs font-medium uppercase tracking-widest text-[var(--color-encre-douce)]">
                {t('forWhomTitle')}
              </h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.forWhom.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-1 text-sm text-[var(--color-encre)]"
                  >
                    {FOR_WHOM_LABELS[tag] ?? tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 9. Bienfaits approuvés */}
          {product.benefits.length > 0 && (
            <div className="border-t border-[var(--color-pierre)] pt-5">
              <h2 className="font-display text-xl text-[var(--color-aubergine)]">
                {t('benefitsTitle')}
              </h2>
              <ul className="mt-3 space-y-2 text-[15px] text-[var(--color-encre)]">
                {product.benefits.map((b) => (
                  <li key={b} className="border-l-2 border-[var(--color-fil-or)] pl-3">
                    {b}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {product.description && (
            <p className="border-t border-[var(--color-pierre)] pt-5 text-base text-[var(--color-encre-douce)]">
              {product.description}
            </p>
          )}
        </div>
      </div>

      {/* 10. Ingrédients clés + 11. Composition INCI */}
      <div className="mt-14 grid gap-10 border-t border-[var(--color-fil-or)] pt-10 md:grid-cols-12">
        <div className="space-y-6 md:col-span-7">
          {product.keyIngredients.length > 0 && (
            <section>
              <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
                {t('keyIngredientsTitle')}
              </h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {product.keyIngredients.map((ing) => (
                  <div
                    key={ing.id}
                    className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-4"
                  >
                    <p className="font-display text-lg text-[var(--color-encre)]">
                      {ing.commonName}
                      {ing.localNames ? ` — ${ing.localNames}` : ''}
                    </p>
                    {ing.role && (
                      <p className="mt-1 text-sm text-[var(--color-encre-douce)]">{ing.role}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 11. Composition complète (INCI, accordéon) */}
          {product.composition.length > 0 && (
            <details className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4">
              <summary className="cursor-pointer font-display text-lg text-[var(--color-aubergine)]">
                {t('inciTitle')}
              </summary>
              <p className="mt-3 text-sm text-[var(--color-encre-douce)]">
                {product.composition.map((i) => i.inciName).join(', ')}
              </p>
            </details>
          )}

          {/* 12. Conseils d'utilisation */}
          {product.usage && (
            <section>
              <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
                {t('usageTitle')}
              </h2>
              <p className="mt-2 text-base text-[var(--color-encre-douce)]">{product.usage}</p>
            </section>
          )}
        </div>

        {/* 13–16. Texture/parfum, Précautions/chaleur, Atelier Dakar, Livraison */}
        <div className="space-y-5 md:col-span-5">
          {(product.texture || product.scent) && (
            <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-5 space-y-2">
              <h2 className="font-display text-xl text-[var(--color-aubergine)]">
                {t('textureScentTitle')}
              </h2>
              {product.texture && (
                <p className="text-sm text-[var(--color-encre)]">
                  <strong>{t('textureLabel')} :</strong> {product.texture}
                </p>
              )}
              {product.scent && (
                <p className="text-sm text-[var(--color-encre)]">
                  <strong>{t('scentLabel')} :</strong> {product.scent}
                </p>
              )}
            </div>
          )}

          <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-2">
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              {t('precautionsTitle')}
            </h2>
            {product.precautions && (
              <p className="text-sm text-[var(--color-encre-douce)]">{product.precautions}</p>
            )}
            <p className="text-sm text-[var(--color-encre-douce)]">
              {product.storageAdvice || t('heatNotice')}
            </p>
            {product.paoMonths && (
              <p className="text-xs font-medium text-[var(--color-aubergine)]">
                {t('paoLabel', { months: product.paoMonths })}
              </p>
            )}
          </div>

          <div className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-5 space-y-2">
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              {t('craftTitle')}
            </h2>
            <p className="text-sm text-[var(--color-encre-douce)]">{t('craftBody')}</p>
          </div>

          <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-2">
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              {t('deliveryPaymentTitle')}
            </h2>
            <p className="text-sm text-[var(--color-encre-douce)]">{t('deliveryPaymentBody')}</p>
          </div>
        </div>
      </div>

      {/* 17. FAQ produit */}
      {kbArticles.length > 0 && (
        <section className="mt-12 border-t border-[var(--color-pierre)] pt-10">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">{t('faqTitle')}</h2>
          <div className="mt-4 space-y-3">
            {kbArticles.slice(0, 3).map((a) => (
              <details
                key={a.key}
                className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4"
              >
                <summary className="cursor-pointer font-display text-lg">{a.title}</summary>
                <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{a.body}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* 17b. Avis clientes vérifiés (Phase 5 — Loi 2021-25) */}
      <section className="mt-12 border-t border-[var(--color-pierre)] pt-10 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {tReviews('title')}
          </h2>
          {reviewsSummary.publishedCount >= 1 && reviewsSummary.averageRating !== null && (
            <p className="text-sm font-medium text-[var(--color-aubergine)]">
              {tReviews('averageSummary', {
                avg: reviewsSummary.averageRating,
                count: reviewsSummary.publishedCount,
              })}
            </p>
          )}
        </div>
        {reviewsSummary.publishedCount === 0 ? (
          <p className="text-sm text-[var(--color-encre-douce)]">{tReviews('empty')}</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {reviewsSummary.reviews.map((rev) => (
              <li
                key={rev.id}
                className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-4 space-y-1.5 text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--color-aubergine)]">
                    {rev.authorDisplayName} · {rev.rating}/5
                  </span>
                  <span className="text-xs font-medium text-[var(--color-succes)]">
                    {tReviews('verifiedBadge')}
                  </span>
                </div>
                {rev.title && <p className="font-medium text-[var(--color-encre)]">{rev.title}</p>}
                <p className="text-[var(--color-encre-douce)]">{rev.comment}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 18. Produits associés (disponibles en premier) */}
      {related.length > 0 && (
        <section className="mt-14 border-t border-[var(--color-pierre)] pt-10">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('relatedTitle')}
          </h2>
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
