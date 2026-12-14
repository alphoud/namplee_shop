import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { getBusinessProfileView } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mentions légales',
  description: "Identification de l'éditeur, contact et hébergement de la boutique Namp'lee.",
}

const LEGAL_STATUS_LABELS: Record<string, string> = {
  individual_unregistered: 'Activité artisanale exercée à titre personnel (en cours de formalisation)',
  entreprise_individuelle: 'Entreprise Individuelle',
  suarl: 'SUARL',
  sarl: 'SARL',
  sas: 'SAS',
  gie: 'GIE',
}

export default async function MentionsLegalesPage() {
  const [t, profile] = await Promise.all([
    getTranslations('legal'),
    getBusinessProfileView(),
  ])

  const isRegistered = profile.legalStatus !== 'individual_unregistered'

  return (
    <article className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-6">
      <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('mentionsTitle')}</h1>
      <hr className="divider-gold" />

      <section className="space-y-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6 text-base">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">Éditeur du site</h2>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="font-medium text-[var(--color-encre)]">Nom commercial</dt>
            <dd className="text-[var(--color-encre-douce)]">{profile.tradeName}</dd>
          </div>
          {profile.legalName && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">Raison sociale</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.legalName}</dd>
            </div>
          )}
          <div>
            <dt className="font-medium text-[var(--color-encre)]">Statut</dt>
            <dd className="text-[var(--color-encre-douce)]">
              {LEGAL_STATUS_LABELS[profile.legalStatus] ?? profile.legalStatus}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-[var(--color-encre)]">Responsable de publication</dt>
            <dd className="text-[var(--color-encre-douce)]">{profile.responsiblePersonName}</dd>
          </div>
          <div>
            <dt className="font-medium text-[var(--color-encre)]">Localisation</dt>
            <dd className="text-[var(--color-encre-douce)]">
              {[profile.addressLine, profile.city, 'Sénégal'].filter(Boolean).join(', ')}
            </dd>
          </div>
          {profile.phones.length > 0 && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">Téléphones / WhatsApp</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.phones.join(' · ')}</dd>
            </div>
          )}
          {profile.contactEmail && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">Email</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.contactEmail}</dd>
            </div>
          )}
          {isRegistered && profile.rccm && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">RCCM</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.rccm}</dd>
            </div>
          )}
          {isRegistered && profile.ninea && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">NINEA</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.ninea}</dd>
            </div>
          )}
          {profile.arpReference && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">Référence cosmétique ARP</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.arpReference}</dd>
            </div>
          )}
          {profile.cdpDeclarationRef && (
            <div>
              <dt className="font-medium text-[var(--color-encre)]">Déclaration CDP</dt>
              <dd className="text-[var(--color-encre-douce)]">{profile.cdpDeclarationRef}</dd>
            </div>
          )}
        </dl>

        {!isRegistered && (
          <p className="mt-3 border-t border-[var(--color-pierre)] pt-3 text-xs text-[var(--color-encre-douce)]">
            {t('unregisteredNotice')}
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">Hébergement</h2>
        <p className="text-sm text-[var(--color-encre-douce)]">{profile.hostingMention}</p>
      </section>
    </article>
  )
}
