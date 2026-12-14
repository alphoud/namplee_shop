import { sql } from 'drizzle-orm'
import Link from 'next/link'
import React from 'react'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'

export const dynamic = 'force-dynamic'

export default async function AtelierDashboardPage() {
  const db = getCommerceDb()
  const container = getContainer()
  const urgentThreshold = new Date(Date.now() + 4 * 60 * 60 * 1000)

  const [statusCountsRes, urgentRes, stockRes, unremitted] = await Promise.all([
    db.execute<{ status: string; count: number }>(sql`
      SELECT status, COUNT(*)::int AS count FROM commerce.orders GROUP BY status
    `),
    db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM commerce.orders
       WHERE status = 'pending_confirmation'
         AND confirmation_expires_at <= ${urgentThreshold}
    `),
    db.execute<{ low_count: number; out_count: number }>(sql`
      SELECT
        COUNT(*) FILTER (WHERE (on_hand - reserved) > 0 AND (on_hand - reserved) <= low_stock_threshold)::int AS low_count,
        COUNT(*) FILTER (WHERE (on_hand - reserved) <= 0)::int AS out_count
      FROM commerce.inventory_levels
    `),
    container.orderOperationsService.listUnremittedCourierCash(),
  ])

  const byStatus = new Map(statusCountsRes.rows.map((r) => [r.status, r.count]))
  const pendingCount = byStatus.get('pending_confirmation') ?? 0
  const urgentCount = urgentRes.rows[0]?.count ?? 0
  const toPrepareCount = (byStatus.get('confirmed') ?? 0) + (byStatus.get('preparing') ?? 0)
  const readyCount = byStatus.get('ready_for_dispatch') ?? 0
  const outCount = byStatus.get('out_for_delivery') ?? 0
  const failedCount = byStatus.get('delivery_failed') ?? 0
  const lowStock = stockRes.rows[0]?.low_count ?? 0
  const outStock = stockRes.rows[0]?.out_count ?? 0
  const cashTotal = unremitted.reduce((sum, s) => sum + (s.cashCollectedXof ?? 0), 0)

  const cards = [
    {
      href: '/admin/atelier/commandes?status=pending_confirmation',
      label: 'À confirmer',
      value: String(pendingCount),
      note: urgentCount > 0 ? `${urgentCount} expirent dans < 4 h` : 'Sous 24 h',
      alert: urgentCount > 0,
    },
    {
      href: '/admin/atelier/commandes?status=confirmed',
      label: 'À préparer',
      value: String(toPrepareCount),
      note: 'Confirmées ou en préparation',
      alert: false,
    },
    {
      href: '/admin/atelier/commandes?status=ready_for_dispatch',
      label: 'Prêtes à partir',
      value: String(readyCount),
      note: 'À assigner au livreur / Yango',
      alert: false,
    },
    {
      href: '/admin/atelier/commandes?status=out_for_delivery',
      label: 'En livraison',
      value: String(outCount),
      note: 'En route vers le destinataire',
      alert: false,
    },
    {
      href: '/admin/atelier/commandes?status=delivery_failed',
      label: 'Échecs livraison',
      value: String(failedCount),
      note: 'À reprogrammer ou retourner',
      alert: failedCount > 0,
    },
    {
      href: '/admin/atelier/stock',
      label: 'Stock bas / épuisé',
      value: `${lowStock} / ${outStock}`,
      note: 'Enregistrer une nouvelle fabrication',
      alert: outStock > 0,
    },
    {
      href: '/admin/atelier/caisse',
      label: 'Caisse livreurs',
      value: Money.of(cashTotal).format(),
      note: `${unremitted.length} course(s) à remettre`,
      alert: cashTotal > 0,
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-[var(--color-aubergine)]">Aujourd&apos;hui</h1>
          <p className="text-sm text-[var(--color-encre-douce)]">
            Vue opérationnelle rapide de l&apos;atelier Namp&apos;lee à Dakar.
          </p>
        </div>
        <Link
          href="/admin/atelier/commandes/nouvelle"
          className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-3 text-sm font-medium text-[var(--color-karite)]"
        >
          + Nouvelle commande (téléphone / WhatsApp)
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            className={`rounded-[6px] border p-5 transition-colors hover:border-[var(--color-aubergine)] ${
              c.alert
                ? 'border-[var(--color-alerte)] bg-[var(--color-lin)]'
                : 'border-[var(--color-pierre)] bg-[var(--color-karite)]'
            }`}
          >
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--color-encre-douce)]">
              {c.label}
            </p>
            <p className="font-display mt-2 text-3xl text-[var(--color-aubergine)]">{c.value}</p>
            <p
              className={`mt-1 text-xs ${
                c.alert ? 'font-medium text-[var(--color-alerte)]' : 'text-[var(--color-encre-douce)]'
              }`}
            >
              {c.note}
            </p>
          </Link>
        ))}
      </div>
    </div>
  )
}
