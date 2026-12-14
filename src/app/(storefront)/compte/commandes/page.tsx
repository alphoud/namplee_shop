import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { AccountNav } from '@/components/storefront/account/AccountNav'
import { ReorderButton } from '@/components/storefront/account/ReorderButton'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mes commandes',
  robots: { index: false, follow: false },
}

export default async function CompteCommandesPage() {
  const [t, tTrack, reqHeaders] = await Promise.all([
    getTranslations('account'),
    getTranslations('track.status'),
    headers(),
  ])
  const container = getContainer()
  const session = await container.customerAuth.getSession(reqHeaders)
  if (!session) {
    redirect('/compte/connexion')
  }

  const orders = await container.customerAccountService.listOrders(session, 50)

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14 space-y-8">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('ordersTitle')}</h1>
        <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{t('ordersSubtitle')}</p>
      </div>

      <AccountNav />

      {orders.length === 0 ? (
        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-6 space-y-3">
          <p className="text-sm text-[var(--color-encre-douce)]">{t('ordersEmpty')}</p>
          <Link
            href="/boutique"
            className="touch-target inline-flex items-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
          >
            {t('overviewShopCta')}
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-[var(--color-encre-douce)]">{t('reorderNote')}</p>
          {orders.map((order) => (
            <article
              key={order.id}
              data-testid={`account-order-row-${order.orderNumber}`}
              className="flex flex-wrap items-center justify-between gap-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/compte/commandes/${encodeURIComponent(order.orderNumber)}`}
                    className="font-display text-xl text-[var(--color-aubergine)] underline"
                  >
                    {order.orderNumber}
                  </Link>
                  <span className="rounded-full border border-[var(--color-pierre)] bg-[var(--color-lin)] px-2.5 py-0.5 text-xs">
                    {tTrack(order.status as never)}
                  </span>
                </div>
                <p className="text-sm text-[var(--color-encre-douce)]">
                  {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'medium' }).format(order.placedAt)}{' '}
                  · {order.itemCount} article(s) · {order.deliveryCommune}
                  {order.isForSomeoneElse
                    ? ` · ${t('ordersForGift', { recipient: order.recipientName })}`
                    : ''}
                </p>
                <p className="text-base font-medium text-[var(--color-encre)]">
                  {Money.of(order.totalXof).format()}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/compte/commandes/${encodeURIComponent(order.orderNumber)}`}
                  className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] px-4 py-2 text-sm text-[var(--color-encre)]"
                >
                  {t('ordersViewDetail')}
                </Link>
                <ReorderButton orderId={order.id} orderNumber={order.orderNumber} />
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
