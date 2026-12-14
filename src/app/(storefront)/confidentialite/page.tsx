import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { getBusinessProfileView, getCurrentLegalDocument } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Politique de confidentialité',
  description: "Protection des données personnelles (Loi sénégalaise 2008-12 / CDP & RGPD) sur Namp'lee.",
}

export default async function ConfidentialitePage() {
  const [t, doc, profile] = await Promise.all([
    getTranslations('legal'),
    getCurrentLegalDocument('confidentialite').catch(() => null),
    getBusinessProfileView().catch(() => null),
  ])

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-6">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">
          {t('privacyTitle')}
        </h1>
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
          "Nous collectons uniquement les données nécessaires à la prise de commande, la confirmation et la livraison à Dakar et Thiès. Aucun cookie publicitaire ou traceur tiers n'est déposé (seuls des cookies strictement nécessaires au panier et à la sécurité sont utilisés)."}
      </div>

      <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-5 text-sm space-y-2">
        <h2 className="font-display text-xl text-[var(--color-aubergine)]">
          Durées de conservation & vos droits
        </h2>
        <p className="text-[var(--color-encre-douce)]">
          Les données de commande sont conservées 10 ans au titre des obligations comptables OHADA
          (avec possibilité d&apos;anonymisation des données personnelles non requises sur demande).
          Les demandes d&apos;alerte retour en stock sont supprimées 30 jours après notification ou
          sur désinscription.
        </p>
        {profile?.cdpDeclarationRef && (
          <p className="text-xs font-medium text-[var(--color-aubergine)]">
            Référence déclaration CDP : {profile.cdpDeclarationRef}
          </p>
        )}
      </section>
    </article>
  )
}
