import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import {
  CheckoutForm,
  type CheckoutInitialBuyer,
  type CheckoutSavedRecipientOption,
} from '@/components/storefront/CheckoutForm'
import { getContainer } from '@/config/container'
import { listActiveDeliveryZones } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Commander',
  robots: { index: false, follow: false },
}

export default async function CommandePage({
  searchParams,
}: {
  searchParams: Promise<{ cadeau?: string }>
}) {
  const [sp, t, zones, reqHeaders] = await Promise.all([
    searchParams,
    getTranslations('checkout'),
    listActiveDeliveryZones(),
    headers(),
  ])

  const container = getContainer()
  const session = await container.customerAuth.getSession(reqHeaders)
  const rawSavedRecipients = session
    ? await container.customerAccountService.listSavedRecipients(session)
    : []

  const initialBuyer: CheckoutInitialBuyer | null = session
    ? {
        name: session.name,
        phoneE164: session.phoneE164,
        email: session.email,
      }
    : null

  const savedRecipients: CheckoutSavedRecipientOption[] = rawSavedRecipients.map((r) => ({
    id: r.id,
    label: r.label,
    recipientName: r.recipientName,
    recipientPhoneE164: r.recipientPhoneE164,
    zoneId: r.zoneId,
    commune: r.commune,
    neighborhood: r.neighborhood,
    landmark: r.landmark,
    addressLine: r.addressLine,
    instructions: r.instructions,
    isDefault: r.isDefault,
  }))

  const zoneOptions = zones
    .filter((z) => z.fee !== null)
    .map((z) => ({
      id: z.id,
      code: z.code,
      name: z.name,
      communes: z.communes,
      feeFormatted: z.fee!.format(),
      freeThresholdFormatted: z.freeShippingThreshold?.format() ?? null,
      etaLabel:
        z.etaMinHours && z.etaMaxHours ? `${z.etaMinHours}–${z.etaMaxHours} h` : null,
    }))

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6 md:py-14">
      <div className="mb-8 max-w-2xl">
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('title')}</h1>
        <p className="mt-2 text-base text-[var(--color-encre-douce)]">{t('subtitle')}</p>
      </div>

      <CheckoutForm
        zones={zoneOptions}
        initialIsGift={sp.cadeau === '1'}
        initialBuyer={initialBuyer}
        savedRecipients={savedRecipients}
      />
    </div>
  )
}
