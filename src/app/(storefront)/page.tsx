import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { ProductCard } from '@/components/storefront/ProductCard'
import { ProductVisualPlaceholder } from '@/components/storefront/ProductVisualPlaceholder'
import { WolofPhrase } from '@/components/storefront/WolofPhrase'
import { getEnv } from '@/config/env'
import { listActiveKbArticles, listStorefrontCatalog } from './_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: "Namp'lee — Chantilly de karité artisanale à Dakar",
  description:
    'Chantilly de beurre de karité pur fouettée à la main à Dakar, cacao brut, coco vierge et huiles végétales. Livraison à Dakar et Thiès.',
}

const KEY_INGREDIENTS_SHOWCASE = [
  { name: 'Beurre de karité pur', local: 'Karité', note: 'Base fouettée légère et nourrissante.' },
  { name: 'Beurre de cacao brut', local: 'Cacao', note: 'Apporte souplesse et douceur veloutée.' },
  { name: 'Huile de coco vierge', local: 'Pressée à froid', note: 'Hydrate et assouplit peau et cheveux.' },
  { name: 'Huile de carapa', local: 'Touloucouna', note: 'Traditionnellement appréciée pour les zones sèches.' },
  { name: 'Huile de nigelle', local: 'Habba sawda', note: 'Soin précieux pour le confort cutané.' },
  { name: "Huile d'argan", local: 'Maroc', note: 'Toucher soyeux sans film gras.' },
]

export default async function HomePage() {
  const t = await getTranslations('home')
  const [products, kbArticles] = await Promise.all([
    listStorefrontCatalog().catch(() => []),
    listActiveKbArticles().catch(() => []),
  ])

  const baseUrl = getEnv().APP_BASE_URL.replace(/\/+$/, '')
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: "Namp'lee",
        url: baseUrl,
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Dakar',
          addressCountry: 'SN',
        },
        contactPoint: [
          {
            '@type': 'ContactPoint',
            telephone: '+221760210000',
            contactType: 'customer service',
            areaServed: 'SN',
            availableLanguage: ['fr', 'wo'],
          },
        ],
      },
      {
        '@type': 'WebSite',
        name: "Namp'lee",
        url: baseUrl,
        inLanguage: 'fr-SN',
      },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* 3. Hero éditorial asymétrique (§10.3) */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 md:grid-cols-12 md:px-6 md:py-20">
        <div className="space-y-6 md:col-span-7">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
            <WolofPhrase className="mr-2 text-[var(--color-aubergine)]">{t('heroWolof')}</WolofPhrase>
            · {t('heroEyebrow')}
          </p>
          <h1 className="font-display text-[40px] leading-[1.06] text-[var(--color-aubergine)] md:text-[60px]">
            {t('heroTitle')}
          </h1>
          <p className="max-w-[58ch] text-lg text-[var(--color-encre-douce)]">
            {t('heroSubtitle')}
          </p>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <Link
              href="/boutique"
              className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-7 py-3.5 text-base font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95"
            >
              {t('heroCtaPrimary')}
            </Link>
            <Link
              href="/commande?cadeau=1"
              className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-aubergine)] px-6 py-3.5 text-base font-medium text-[var(--color-aubergine)] hover:bg-[var(--color-lin)]"
            >
              {t('heroCtaSecondary')}
            </Link>
          </div>
        </div>

        <div className="md:col-span-5">
          <div className="rounded-[6px] border border-[var(--color-fil-or)] p-2">
            <ProductVisualPlaceholder productName="Chantilly de karité artisanale Namp'lee" packaging="glass_jar" />
          </div>
        </div>
      </section>

      <hr className="divider-gold mx-auto max-w-6xl" />

      {/* 4. Nos chantillys — disponibles en premier (BR-STK-02) */}
      <section className="mx-auto max-w-6xl px-4 py-16 md:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
              {t('productsEyebrow')}
            </p>
            <h2 className="font-display mt-2 text-3xl text-[var(--color-aubergine)] md:text-4xl">
              {t('productsTitle')}
            </h2>
          </div>
          <Link
            href="/boutique"
            className="text-sm font-medium text-[var(--color-aubergine)] underline underline-offset-4"
          >
            {t('productsViewAll')}
          </Link>
        </div>

        {products.length === 0 ? (
          <div className="mt-8 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-8 text-center">
            <p className="text-base text-[var(--color-encre-douce)]">{t('productsEmpty')}</p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.slice(0, 6).map((product, idx) => (
              <ProductCard
                key={product.id}
                product={product}
                indexLabel={`N°${idx + 1}`}
              />
            ))}
          </div>
        )}
      </section>

      {/* 5. Les ingrédients */}
      <section className="border-y border-[var(--color-pierre)] bg-[var(--color-lin)] py-16">
        <div className="mx-auto max-w-6xl px-4 md:px-6">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
            {t('ingredientsEyebrow')}
          </p>
          <h2 className="font-display mt-2 text-3xl text-[var(--color-aubergine)] md:text-4xl">
            {t('ingredientsTitle')}
          </h2>
          <p className="mt-3 max-w-[65ch] text-base text-[var(--color-encre-douce)]">
            {t('ingredientsSubtitle')}
          </p>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {KEY_INGREDIENTS_SHOWCASE.map((ing) => (
              <div
                key={ing.name}
                className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-xl text-[var(--color-encre)]">{ing.name}</h3>
                  <span className="text-xs font-medium uppercase tracking-wider text-[var(--color-aubergine)]">
                    {ing.local}
                  </span>
                </div>
                <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{ing.note}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Histoire & 7. Bloc Diaspora */}
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-12 md:px-6">
        <div className="space-y-4 md:col-span-6">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
            {t('storyEyebrow')}
          </p>
          <h2 className="font-display text-3xl text-[var(--color-aubergine)] md:text-4xl">
            {t('storyTitle')}
          </h2>
          <p className="max-w-[58ch] text-base text-[var(--color-encre-douce)]">
            {t('storyBody')}
          </p>
          <Link
            href="/notre-histoire"
            className="touch-target inline-flex items-center text-sm font-medium text-[var(--color-aubergine)] underline underline-offset-4"
          >
            {t('storyCta')}
          </Link>
        </div>

        <div className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-7 md:col-span-6">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-aubergine)]">
            {t('diasporaEyebrow')}
          </p>
          <h2 className="font-display mt-2 text-2xl text-[var(--color-aubergine)] md:text-3xl">
            {t('diasporaTitle')}
          </h2>
          <p className="mt-3 text-base text-[var(--color-encre-douce)]">{t('diasporaBody')}</p>
          <Link
            href="/commande?cadeau=1"
            className="touch-target mt-6 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
          >
            {t('diasporaCta')}
          </Link>
        </div>
      </section>

      {/* 8. Comment ça marche */}
      <section className="mx-auto max-w-6xl px-4 py-12 md:px-6">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
          {t('howEyebrow')}
        </p>
        <h2 className="font-display mt-2 text-3xl text-[var(--color-aubergine)]">{t('howTitle')}</h2>
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { title: t('howStep1Title'), desc: t('howStep1Desc') },
            { title: t('howStep2Title'), desc: t('howStep2Desc') },
            { title: t('howStep3Title'), desc: t('howStep3Desc') },
            { title: t('howStep4Title'), desc: t('howStep4Desc') },
          ].map((step) => (
            <div
              key={step.title}
              className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5"
            >
              <h3 className="font-display text-lg text-[var(--color-aubergine)]">{step.title}</h3>
              <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 9. Réassurance */}
      <section className="mx-auto max-w-6xl px-4 py-10 md:px-6">
        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6 md:p-8">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
            {t('reassuranceEyebrow')}
          </p>
          <h2 className="font-display mt-1 text-2xl text-[var(--color-aubergine)]">
            {t('reassuranceTitle')}
          </h2>
          <ul className="mt-5 grid grid-cols-1 gap-3 text-sm text-[var(--color-encre)] sm:grid-cols-2 lg:grid-cols-4">
            <li className="border-l-2 border-[var(--color-fil-or)] pl-3">{t('reassurance1')}</li>
            <li className="border-l-2 border-[var(--color-fil-or)] pl-3">{t('reassurance2')}</li>
            <li className="border-l-2 border-[var(--color-fil-or)] pl-3">{t('reassurance3')}</li>
            <li className="border-l-2 border-[var(--color-fil-or)] pl-3">{t('reassurance4')}</li>
          </ul>
        </div>
      </section>

      {/* 10. FAQ courte */}
      {kbArticles.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-12 md:px-6">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
                {t('faqEyebrow')}
              </p>
              <h2 className="font-display mt-2 text-3xl text-[var(--color-aubergine)]">
                {t('faqTitle')}
              </h2>
            </div>
            <Link
              href="/faq"
              className="text-sm font-medium text-[var(--color-aubergine)] underline underline-offset-4"
            >
              {t('faqViewAll')}
            </Link>
          </div>
          <div className="mt-6 space-y-3">
            {kbArticles.slice(0, 4).map((article) => (
              <details
                key={article.key}
                className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4"
              >
                <summary className="cursor-pointer font-display text-lg text-[var(--color-encre)]">
                  {article.title}
                </summary>
                <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{article.body}</p>
              </details>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
