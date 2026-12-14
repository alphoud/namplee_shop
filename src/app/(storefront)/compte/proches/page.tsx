import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { AccountNav } from '@/components/storefront/account/AccountNav'
import { SavedRecipientsManager } from '@/components/storefront/account/SavedRecipientsManager'
import { getContainer } from '@/config/container'
import { listActiveDeliveryZones } from '../../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mes proches',
  robots: { index: false, follow: false },
}

export default async function CompteProchesPage() {
  const [t, reqHeaders, zones] = await Promise.all([
    getTranslations('account'),
    headers(),
    listActiveDeliveryZones(),
  ])

  const container = getContainer()
  const session = await container.customerAuth.getSession(reqHeaders)
  if (!session) {
    redirect('/compte/connexion')
  }

  const recipients = await container.customerAccountService.listSavedRecipients(session)

  const zoneOptions = zones
    .filter((z) => z.fee !== null)
    .map((z) => ({
      id: z.id,
      name: z.name,
      communes: z.communes,
    }))

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14 space-y-8">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">
          {t('recipientsTitle')}
        </h1>
        <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{t('recipientsSubtitle')}</p>
      </div>

      <AccountNav />

      <SavedRecipientsManager initialRecipients={recipients} zones={zoneOptions} />
    </div>
  )
}
