import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { AccountNav } from '@/components/storefront/account/AccountNav'
import { ReorderButton } from '@/components/storefront/account/ReorderButton'
import { WolofPhrase } from '@/components/storefront/WolofPhrase'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mon espace',
  robots: { index: false, follow: false },
}

export default async function ComptePage() {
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

  const [orders, recipients] = await Promise.all([
    container.customerAccountService.listOrders(session, 10),
    container.customerAccountService.listSavedRecipients(session),
  ])

  const recentOrders = orders.slice(0, 3)

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14 space-y-8">
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
          {t('overviewEyebrow')}
        </p>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">
          <WolofPhrase>Dalal ak jàmm</WolofPhrase>, {session.name}
        </h1>
        <p className="text-sm text-[var(--color-encre-douce)]">
          {t('overviewPhone', { phone: session.phoneE164 })}
          {session.email ? ` · ${session.email}` : ''}
        </p>
      </div>

      <AccountNav />

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/compte/commandes"
          className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/60 p-5 transition-colors hover:border-[var(--color-aubergine)]"
        >
          <p className="text-xs uppercase tracking-wider text-[var(--color-encre-douce)]">
            {t('navOrders')}
          </p>
          <p className="font-display mt-1 text-3xl text-[var(--color-aubergine)]">
            {t('overviewOrdersCount', { count: orders.length })}
          </p>
        </Link>

        <Link
          href="/compte/proches"
          className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/60 p-5 transition-colors hover:border-[var(--color-aubergine)]"
        >
          <p className="text-xs uppercase tracking-wider text-[var(--color-encre-douce)]">
            {t('navRecipients')}
          </p>
          <p className="font-display mt-1 text-3xl text-[var(--color-aubergine)]">
            {t('overviewRecipientsCount', { count: recipients.length })}
          </p>
        </Link>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('overviewRecentOrders')}
          </h2>
          {orders.length > 0 && (
            <Link
              href="/compte/commandes"
              className="text-sm font-medium text-[var(--color-aubergine)] underline"
            >
              {t('overviewViewAllOrders')}
            </Link>
          )}
        </div>

        {recentOrders.length === 0 ? (
          <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-6 space-y-3">
            <p className="text-sm text-[var(--color-encre-douce)]">{t('overviewNoOrders')}</p>
            <Link
              href="/boutique"
              className="touch-target inline-flex items-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              {t('overviewShopCta')}
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {recentOrders.map((order) => (
              <article
                key={order.id}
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
                    {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'medium' }).format(
                      order.placedAt,
                    )}{' '}
                    · {order.deliveryCommune}
                    {order.isForSomeoneElse
                      ? ` · ${t('ordersForGift', { recipient: order.recipientName })}`
                      : ''}
                  </p>
                  <p className="text-sm font-medium text-[var(--color-encre)]">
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
      </section>
    </div>
  )
}
