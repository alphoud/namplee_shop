import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { getCurrentLegalDocument, listActiveDeliveryZones } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Livraison & retours',
  description: 'Zones de livraison Dakar à Thiès, frais, délais 24–48 h et politique de retours.',
}

export default async function LivraisonRetoursPage() {
  const [t, zones, doc] = await Promise.all([
    getTranslations('legal'),
    listActiveDeliveryZones().catch(() => []),
    getCurrentLegalDocument('livraison_retours').catch(() => null),
  ])

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-8">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">
          {t('deliveryReturnsTitle')}
        </h1>
        {doc && (
          <p className="mt-2 text-xs text-[var(--color-encre-douce)]">
            {t('versionLabel', { version: doc.version })}
          </p>
        )}
      </div>
      <hr className="divider-gold" />

      <section className="space-y-3">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
          Zones desservies actuellement
        </h2>
        <p className="text-sm text-[var(--color-encre-douce)]">
          Nous livrons exclusivement à Dakar et ses environs jusqu&apos;à Thiès. Aucune expédition
          internationale n&apos;est proposée, mais vous pouvez commander depuis l&apos;étranger pour
          un proche au Sénégal.
        </p>

        <div className="space-y-3">
          {zones.map((z) => (
            <div
              key={z.id}
              className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-xl text-[var(--color-encre)]">{z.name}</h3>
                <span className="text-sm font-medium text-[var(--color-aubergine)]">
                  {z.fee ? z.fee.format() : 'Sur confirmation'}
                  {z.freeShippingThreshold
                    ? ` · Offerte dès ${z.freeShippingThreshold.format()}`
                    : ''}
                </span>
              </div>
              {z.etaMinHours && z.etaMaxHours && (
                <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                  Délai indicatif : {z.etaMinHours}–{z.etaMaxHours} h après confirmation.
                </p>
              )}
              <p className="mt-2 text-xs text-[var(--color-encre-douce)]">
                Communes : {z.communes.join(', ')}.
              </p>
            </div>
          ))}
        </div>
      </section>

      {doc?.content && (
        <section className="space-y-3 whitespace-pre-line text-base text-[var(--color-encre)]">
          {doc.content}
        </section>
      )}
    </article>
  )
}
