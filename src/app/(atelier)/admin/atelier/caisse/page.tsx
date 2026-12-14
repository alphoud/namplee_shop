'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface UnremittedShipment {
  id: string
  orderId: string
  courierName: string | null
  cashCollectedFormatted: string
  cashCollectedAt: string | null
}

export default function AtelierCashPage() {
  const [totalFormatted, setTotalFormatted] = useState('0 F CFA')
  const [shipments, setShipments] = useState<UnremittedShipment[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const res = await fetch('/api/admin/cash', { cache: 'no-store' })
    if (!res.ok) return
    const json = (await res.json()) as {
      totalFormatted?: string
      shipments?: UnremittedShipment[]
    }
    setTotalFormatted(json.totalFormatted ?? '0 F CFA')
    setShipments(json.shipments ?? [])
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  async function handleRemit(shipmentId: string) {
    setBusyId(shipmentId)
    await fetch('/api/admin/cash/remit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shipmentId }),
    })
    setBusyId(null)
    await reload()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl text-[var(--color-aubergine)]">Caisse livreurs</h1>
        <p className="mt-1 text-base text-[var(--color-encre-douce)]">
          Total à récupérer auprès des livreurs :{' '}
          <strong data-testid="atelier-cash-total" className="text-[var(--color-aubergine)]">
            {totalFormatted}
          </strong>
        </p>
      </div>

      {shipments.length === 0 ? (
        <p className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6 text-sm text-[var(--color-encre-douce)]">
          Aucun encaissement en attente de remise.
        </p>
      ) : (
        <ul className="space-y-3">
          {shipments.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4"
            >
              <div>
                <p className="font-display text-lg text-[var(--color-aubergine)]">
                  {s.courierName || 'Livreur interne'} · {s.cashCollectedFormatted}
                </p>
                <p className="text-xs text-[var(--color-encre-douce)]">
                  Expédition {s.id.slice(-8)}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === s.id}
                data-testid={`atelier-remit-${s.id}`}
                onClick={() => void handleRemit(s.id)}
                className="touch-target rounded-[4px] bg-[var(--color-succes)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)] disabled:opacity-50"
              >
                {busyId === s.id ? 'Validation…' : 'Remis ✓'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
