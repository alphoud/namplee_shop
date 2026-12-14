import type { Metadata } from 'next'
import Link from 'next/link'
import React from 'react'
import { WolofPhrase } from '@/components/storefront/WolofPhrase'
import { getCmsPage } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Notre histoire',
  description: "Découvrez l'histoire familiale de Namp'lee, chantilly de karité fouettée à la main à Dakar.",
}

export default async function NotreHistoirePage() {
  const cmsPage = await getCmsPage('notre-histoire').catch(() => null)

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-6">
      <p className="text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-encre-douce)]">
        Atelier artisanal · Dakar, Sénégal
      </p>
      <h1 className="font-display text-4xl text-[var(--color-aubergine)] md:text-5xl">
        {cmsPage?.title || "« Namp'lee », une histoire de famille"}
      </h1>
      <hr className="divider-gold" />

      {cmsPage?.content ? (
        <div className="space-y-4 whitespace-pre-line text-base leading-relaxed text-[var(--color-encre)]">
          {cmsPage.content}
        </div>
      ) : (
        <div className="space-y-5 text-base leading-relaxed text-[var(--color-encre)]">
          <p>
            Dans une langue sénégalaise, <strong>Namp&apos;lee</strong> signifie « petite fille ».
            C&apos;est un nom plein de tendresse, inspiré par les gestes transmis en famille, de{' '}
            <WolofPhrase>sama yaay</WolofPhrase> jusqu&apos;à notre atelier à Dakar.
          </p>
          <p>
            Chaque pot est préparé en petite fournée : du beurre de karité pur, longuement fouetté
            à la main pour devenir léger et fondant, marié au beurre de cacao brut, à l&apos;huile
            de coco vierge pressée à froid et aux huiles végétales choisies avec exigence.
          </p>
          <p>
            Nous livrons uniquement à Dakar et ses environs jusqu&apos;à Thiès afin de garder la
            maîtrise totale de la fraîcheur et du soin apporté à chaque remise, y compris lorsque
            vous offrez un pot à un proche depuis la diaspora.
          </p>
        </div>
      )}

      <div className="pt-4">
        <Link
          href="/boutique"
          className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
        >
          Découvrir nos chantillys
        </Link>
      </div>
    </article>
  )
}
