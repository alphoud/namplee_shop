import Link from 'next/link'
import React from 'react'
import { getContainer } from '@/config/container'
import type { OrderStatus } from '@/modules/orders'
import { Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

const STATUS_TABS: ReadonlyArray<{ value?: OrderStatus; label: string }> = [
  { label: 'Toutes' },
  { value: 'pending_confirmation', label: 'À confirmer' },
  { value: 'confirmed', label: 'Confirmées' },
  { value: 'preparing', label: 'Préparation' },
  { value: 'ready_for_dispatch', label: 'Prêtes' },
  { value: 'out_for_delivery', label: 'En livraison' },
  { value: 'delivery_failed', label: 'Échecs' },
  { value: 'delivered', label: 'Livrées' },
  { value: 'cancelled', label: 'Annulées' },
]

export default async function AtelierOrdersListPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>
}) {
  const sp = await searchParams
  const status = STATUS_TABS.find((t) => t.value === sp.status)?.value
  const q = sp.q?.trim().toLowerCase() ?? ''

  const allOrders = await getContainer().orderRepository.listOrders({ status, limit: 100 })
  const orders = q
    ? allOrders.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.buyerName.toLowerCase().includes(q) ||
          o.buyerPhoneE164.includes(q) ||
          o.recipientName.toLowerCase().includes(q) ||
          o.recipientPhoneE164.includes(q),
      )
    : allOrders

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl text-[var(--color-aubergine)]">Commandes</h1>
        <form method="GET" className="flex gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <input
            type="search"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="N° commande ou téléphone"
            className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2 text-sm text-[var(--color-karite)]"
          >
            Filtrer
          </button>
        </form>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => (
          <Link
            key={tab.label}
            href={
              tab.value
                ? `/admin/atelier/commandes?status=${tab.value}`
                : '/admin/atelier/commandes'
            }
            className={`rounded-full px-3.5 py-1.5 text-sm ${
              status === tab.value
                ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                : 'border border-[var(--color-pierre)] bg-[var(--color-lin)] text-[var(--color-encre)]'
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {orders.length === 0 ? (
        <p className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6 text-sm text-[var(--color-encre-douce)]">
          Aucune commande trouvée.
        </p>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/admin/atelier/commandes/${order.id}`}
              data-testid={`atelier-order-row-${order.orderNumber}`}
              className="flex flex-col justify-between gap-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4 transition-colors hover:border-[var(--color-aubergine)] sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg text-[var(--color-aubergine)]">
                    {order.orderNumber}
                  </span>
                  <span className="badge-parallelogram bg-[var(--color-lin)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-encre)] border border-[var(--color-pierre)]">
                    <span>{order.status}</span>
                  </span>
                  {order.isForSomeoneElse && (
                    <span className="rounded-full bg-[var(--color-orchidee)]/30 px-2 py-0.5 text-xs">
                      Cadeau
                    </span>
                  )}
                  <span className="text-xs text-[var(--color-encre-douce)]">
                    Paiement : {order.paymentStatus}
                  </span>
                </div>
                <p className="text-sm text-[var(--color-encre)]">
                  {order.buyerName} ({order.buyerPhoneE164}) → {order.deliveryCommune} (
                  {order.deliveryNeighborhood})
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-xl text-[var(--color-aubergine)]">
                  {Money.of(order.totalXof).format()}
                </p>
                <p className="text-xs text-[var(--color-encre-douce)]">
                  {order.placedAt.toLocaleString('fr-SN', { timeZone: 'Africa/Dakar' })}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
