import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { getCurrentLegalDocument } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Conditions générales de vente',
  description: "Conditions générales de vente en vigueur pour la boutique Namp'lee à Dakar.",
}

export default async function CgvPage() {
  const [t, doc] = await Promise.all([
    getTranslations('legal'),
    getCurrentLegalDocument('cgv').catch(() => null),
  ])

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-6">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('cgvTitle')}</h1>
        {doc && (
          <p className="mt-2 text-xs text-[var(--color-encre-douce)]">
            {t('versionLabel', { version: doc.version })}
            {doc.publishedAt
              ? ` · ${t('effectiveFromLabel', {
                  date: new Date(doc.publishedAt).toLocaleDateString('fr-SN'),
                })}`
              : ''}
          </p>
        )}
      </div>
      <hr className="divider-gold" />

      <div className="space-y-4 whitespace-pre-line text-base leading-relaxed text-[var(--color-encre)]">
        {doc?.content ||
          "Les prix sont exprimés en Francs CFA (F CFA) toutes taxes comprises. La livraison est assurée exclusivement à Dakar et ses environs jusqu'à Thiès. Toute commande est confirmée par l'acheteur sous 24 h avant préparation et expédition."}
      </div>
    </article>
  )
}
