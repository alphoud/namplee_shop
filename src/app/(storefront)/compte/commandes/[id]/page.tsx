import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { AccountNav } from '@/components/storefront/account/AccountNav'
import { ReorderButton } from '@/components/storefront/account/ReorderButton'
import { VerifiedReviewForm } from '@/components/storefront/account/ReviewForm'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Détail commande',
  robots: { index: false, follow: false },
}

export default async function CompteCommandeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const [{ id }, t, tTrack, reqHeaders] = await Promise.all([
    params,
    getTranslations('account'),
    getTranslations('track.status'),
    headers(),
  ])

  const container = getContainer()
  const session = await container.customerAuth.getSession(reqHeaders)
  if (!session) {
    redirect('/compte/connexion')
  }

  const detailRes = await container.customerAccountService.getOrderDetail(session, id)
  if (!detailRes.ok) {
    notFound()
  }
  const order = detailRes.value
  const [documents, variants] = await Promise.all([
    container.orderRepository.listCommercialDocuments(order.id).catch(() => []),
    order.status === 'delivered'
      ? container.catalogReader
          .getSellableVariants(order.items.map((i) => i.variantId))
          .catch(() => [])
      : Promise.resolve([]),
  ])
  const reviewableItems = Array.from(
    new Map(variants.map((v) => [v.productId, { productId: v.productId, productName: v.productName }])).values(),
  )

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/compte/commandes"
            className="text-xs font-medium text-[var(--color-aubergine)] underline"
          >
            ← {t('orderDetailBack')}
          </Link>
          <h1 className="font-display mt-2 text-3xl text-[var(--color-aubergine)] md:text-4xl">
            {t('orderDetailTitle', { orderNumber: order.orderNumber })}
          </h1>
          <p className="mt-1 text-sm text-[var(--color-encre-douce)]">
            {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'long' }).format(order.placedAt)} ·{' '}
            {tTrack(order.status as never)}
          </p>
        </div>
        <ReorderButton orderId={order.id} orderNumber={order.orderNumber} />
      </div>

      <AccountNav />

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
          <h2 className="font-display text-xl text-[var(--color-aubergine)]">
            {t('orderDetailItems')}
          </h2>
          <ul className="divide-y divide-[var(--color-pierre)] text-sm">
            {order.items.map((item) => (
              <li key={item.variantId} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="font-medium text-[var(--color-encre)]">{item.productName}</p>
                  <p className="text-xs text-[var(--color-encre-douce)]">
                    {item.formatLabel} × {item.quantity} ({Money.of(item.unitPriceXof).format()})
                  </p>
                </div>
                <span className="font-medium">{Money.of(item.lineTotalXof).format()}</span>
              </li>
            ))}
          </ul>

          <div className="border-t border-[var(--color-fil-or)] pt-3 space-y-1 text-sm">
            <div className="flex justify-between text-[var(--color-encre-douce)]">
              <span>Sous-total</span>
              <span>{Money.of(order.subtotalXof).format()}</span>
            </div>
            <div className="flex justify-between text-[var(--color-encre-douce)]">
              <span>Livraison</span>
              <span>
                {order.shippingFeeXof === 0 ? 'Offerte' : Money.of(order.shippingFeeXof).format()}
              </span>
            </div>
            <div className="flex justify-between pt-1 text-base font-medium text-[var(--color-aubergine)]">
              <span>{t('orderDetailTotals')}</span>
              <span>{Money.of(order.totalXof).format()}</span>
            </div>
          </div>
        </section>

        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-5 space-y-2 text-sm">
          <h2 className="font-display text-xl text-[var(--color-aubergine)]">
            {t('orderDetailDelivery')}
          </h2>
          <p className="font-medium text-[var(--color-encre)]">
            {order.recipientName} · {order.recipientPhoneE164}
          </p>
          <p className="text-[var(--color-encre-douce)]">
            {order.deliveryZoneName} — {order.deliveryCommune}
          </p>
          <p className="text-[var(--color-encre-douce)]">
            {order.deliveryNeighborhood} ({order.deliveryLandmark})
          </p>
          {order.deliveryAddressLine && (
            <p className="text-[var(--color-encre-douce)]">{order.deliveryAddressLine}</p>
          )}
          {order.giftMessage && (
            <p className="mt-2 rounded-[4px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-3 text-xs italic">
              « {order.giftMessage} »
            </p>
          )}
        </section>
      </div>

      {documents.length > 0 && (
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-2 text-sm">
          <h2 className="font-display text-xl text-[var(--color-aubergine)]">
            Documents commerciaux
          </h2>
          <ul className="divide-y divide-[var(--color-pierre)]">
            {documents.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium text-[var(--color-encre)]">
                  {doc.type === 'invoice'
                    ? 'Facture'
                    : doc.type === 'credit_note'
                      ? 'Avoir'
                      : 'Reçu de commande'}{' '}
                  {doc.number ?? ''}
                </span>
                <span className="text-xs text-[var(--color-encre-douce)]">
                  {new Intl.DateTimeFormat('fr-SN', { dateStyle: 'medium' }).format(doc.issuedAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {order.status === 'delivered' && reviewableItems.length > 0 && (
        <VerifiedReviewForm orderId={order.id} items={reviewableItems} />
      )}
    </div>
  )
}
