import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { ConfirmOrderButton } from '@/components/storefront/ConfirmOrderButton'
import { getContainer } from '@/config/container'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Confirmer ma commande',
  robots: { index: false, follow: false },
}

/**
 * Page de confirmation par lien (§9.2, T-CNF-01) :
 * Le GET est STRICTEMENT en lecture seule (ne confirme jamais).
 * La confirmation s'effectue uniquement au clic (POST /api/orders/confirm/[orderNumber]).
 */
export default async function ConfirmOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>
  searchParams: Promise<{ t?: string }>
}) {
  const [{ orderNumber }, sp, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('confirm'),
  ])
  const token = sp.t ?? ''

  const inspection = await getContainer().orderConfirmationService.inspectConfirmationLink(
    orderNumber,
    token,
  )

  if (!inspection.ok) {
    const isExpired = inspection.error.code === 'CONFIRMATION_EXPIRED'
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-7 space-y-4">
          <h1 className="font-display text-3xl text-[var(--color-aubergine)]">
            {isExpired ? t('expiredTitle') : t('invalidTitle')}
          </h1>
          <p className="text-base text-[var(--color-encre-douce)]">
            {isExpired ? t('expiredBody') : t('invalidBody')}
          </p>
          <Link
            href="/boutique"
            className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
          >
            {t('reorderCta')}
          </Link>
        </div>
      </div>
    )
  }

  const view = inspection.value

  return (
    <div className="mx-auto max-w-xl px-4 py-12 md:py-16">
      <div className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-6 md:p-8 space-y-6">
        <div>
          <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
            {view.orderNumber}
          </p>
          <h1 className="font-display mt-1 text-3xl text-[var(--color-aubergine)]">
            {view.alreadyConfirmed ? t('alreadyConfirmedTitle') : t('title')}
          </h1>
          <p className="mt-2 text-sm text-[var(--color-encre-douce)]">
            {view.alreadyConfirmed ? t('alreadyConfirmedBody') : t('subtitle')}
          </p>
        </div>

        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/60 p-4 space-y-2 text-sm">
          <p>
            <strong>Livraison :</strong> {view.deliveryCommune}
            {view.isForSomeoneElse ? ` (pour ${view.recipientFirstName})` : ''}
          </p>
          <ul className="space-y-1 border-t border-[var(--color-pierre)] pt-2">
            {view.items.map((item, idx) => (
              <li key={`${item.productName}-${idx}`} className="flex justify-between">
                <span>
                  {item.quantity} × {item.productName} ({item.formatLabel})
                </span>
                <span>{item.lineTotalFormatted}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-[var(--color-fil-or)] pt-2 font-medium">
            <span>Total</span>
            <span className="font-display text-lg text-[var(--color-aubergine)]">
              {view.totalFormatted}
            </span>
          </div>
        </div>

        {view.alreadyConfirmed ? (
          <Link
            href="/suivi"
            className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
          >
            {t('trackCta')}
          </Link>
        ) : (
          <ConfirmOrderButton orderNumber={view.orderNumber} token={token} />
        )}
      </div>
    </div>
  )
}
