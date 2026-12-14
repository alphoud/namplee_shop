'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface SalesAnalyticsData {
  readonly period: string
  readonly kpis: {
    readonly totalOrders: number
    readonly confirmedOrders: number
    readonly deliveredOrders: number
    readonly cancelledOrders: number
    readonly expiredCancelledOrders: number
    readonly confirmationRatePct: number
    readonly netCollectedXof: number
    readonly netCollectedFormatted: string
    readonly paidInXof: number
    readonly refundedOutXof: number
    readonly deliveredGrossXof: number
    readonly averageOrderValueXof: number
    readonly averageOrderValueFormatted: string
    readonly discountsXof: number
    readonly discountsFormatted: string
    readonly taxIncludedXof: number
    readonly taxIncludedFormatted: string
  }
  readonly channelSplit: {
    readonly local: { readonly ordersCount: number; readonly revenueXof: number; readonly revenueFormatted: string }
    readonly diasporaGift: { readonly ordersCount: number; readonly revenueXof: number; readonly revenueFormatted: string }
  }
  readonly byZone: ReadonlyArray<{
    readonly zoneName: string
    readonly ordersCount: number
    readonly revenueXof: number
    readonly revenueFormatted: string
  }>
  readonly byPaymentMethod: ReadonlyArray<{
    readonly paymentMethod: string
    readonly ordersCount: number
    readonly revenueXof: number
    readonly revenueFormatted: string
  }>
  readonly topVariants: ReadonlyArray<{
    readonly sku: string
    readonly productName: string
    readonly formatLabel: string
    readonly unitsSold: number
    readonly revenueXof: number
    readonly revenueFormatted: string
  }>
}

const PERIODS = [
  { key: '7', label: '7 jours' },
  { key: '30', label: '30 jours' },
  { key: '90', label: '90 jours' },
  { key: 'all', label: 'Tout' },
]

export default function AtelierVentesPage() {
  const [period, setPeriod] = useState('30')
  const [data, setData] = useState<SalesAnalyticsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (days: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/analytics/sales?days=${encodeURIComponent(days)}`, {
        cache: 'no-store',
      })
      const json = (await res.json()) as SalesAnalyticsData & { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Accès refusé ou erreur de chargement.')
        setData(null)
      } else {
        setData(json)
      }
    } catch {
      setError('Impossible de charger le tableau de bord des ventes.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(period)
  }, [load, period])

  const maxZoneRev = Math.max(1, ...(data?.byZone.map((z) => z.revenueXof) ?? [1]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-fil-or)] pb-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
            Pilotage &amp; Comptabilité OHADA
          </p>
          <h1
            data-testid="atelier-sales-title"
            className="font-display text-3xl text-[var(--color-aubergine)]"
          >
            Tableau de bord des ventes
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={`touch-target rounded-[4px] border px-3 py-1.5 text-xs font-medium ${
                period === p.key
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-white text-[var(--color-encre)]'
              }`}
            >
              {p.label}
            </button>
          ))}
          <a
            href={`/api/admin/analytics/sales?days=${encodeURIComponent(period)}&format=csv`}
            data-testid="atelier-sales-csv-export"
            className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-lin)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-aubergine)] hover:bg-[var(--color-pierre)]/50"
          >
            Export CSV comptable
          </a>
        </div>
      </div>

      {error && (
        <div className="rounded-[6px] border border-[var(--color-alerte)] bg-[var(--color-alerte)]/10 p-4 text-sm text-[var(--color-alerte)]">
          {error}
        </div>
      )}

      {loading && <p className="text-sm text-[var(--color-encre-douce)]">Chargement…</p>}

      {!loading && data && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-4">
              <p className="text-xs uppercase text-[var(--color-encre-douce)]">CA encaissé net</p>
              <p
                data-testid="sales-kpi-net-collected"
                className="font-display mt-1 text-2xl text-[var(--color-aubergine)]"
              >
                {data.kpis.netCollectedFormatted}
              </p>
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                Panier moyen : {data.kpis.averageOrderValueFormatted}
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-4">
              <p className="text-xs uppercase text-[var(--color-encre-douce)]">Commandes</p>
              <p className="font-display mt-1 text-2xl text-[var(--color-aubergine)]">
                {data.kpis.totalOrders}
              </p>
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                {data.kpis.deliveredOrders} livrées · {data.kpis.cancelledOrders} annulées (
                {data.kpis.confirmationRatePct} % confirmées)
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-4">
              <p className="text-xs uppercase text-[var(--color-encre-douce)]">
                Diaspora (« Pour un proche »)
              </p>
              <p className="font-display mt-1 text-2xl text-[var(--color-aubergine)]">
                {data.channelSplit.diasporaGift.revenueFormatted}
              </p>
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                {data.channelSplit.diasporaGift.ordersCount} cadeau(x) vs{' '}
                {data.channelSplit.local.ordersCount} local(aux)
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-4">
              <p className="text-xs uppercase text-[var(--color-encre-douce)]">
                Remises &amp; TVA incluse
              </p>
              <p className="font-display mt-1 text-2xl text-[var(--color-aubergine)]">
                {data.kpis.discountsFormatted}
              </p>
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                TVA incluse : {data.kpis.taxIncludedFormatted}
              </p>
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-5 space-y-3">
              <h2 className="font-display text-xl text-[var(--color-aubergine)]">
                Répartition par zone (Dakar → Thiès)
              </h2>
              {data.byZone.length === 0 ? (
                <p className="text-sm text-[var(--color-encre-douce)]">Aucune commande sur la période.</p>
              ) : (
                <ul className="space-y-3 text-sm">
                  {data.byZone.map((z) => {
                    const widthPct = Math.max(4, Math.round((z.revenueXof / maxZoneRev) * 100))
                    return (
                      <li key={z.zoneName} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="font-medium">{z.zoneName}</span>
                          <span className="text-xs text-[var(--color-encre-douce)]">
                            {z.ordersCount} cmd · {z.revenueFormatted}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded bg-[var(--color-lin)]">
                          <div
                            className="h-2 rounded bg-[var(--color-aubergine)]"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-5 space-y-3">
              <h2 className="font-display text-xl text-[var(--color-aubergine)]">
                Top soins vendus
              </h2>
              {data.topVariants.length === 0 ? (
                <p className="text-sm text-[var(--color-encre-douce)]">Aucune vente sur la période.</p>
              ) : (
                <ul className="divide-y divide-[var(--color-pierre)] text-sm">
                  {data.topVariants.map((v) => (
                    <li key={v.sku} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <p className="font-medium">{v.productName}</p>
                        <p className="text-xs text-[var(--color-encre-douce)]">
                          {v.formatLabel} · {v.unitsSold} pot(s)
                        </p>
                      </div>
                      <span className="font-medium text-[var(--color-aubergine)]">
                        {v.revenueFormatted}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
