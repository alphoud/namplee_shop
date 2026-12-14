'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface StockItem {
  variantId: string
  sku: string
  formatLabel: string
  productName: string
  productStatus: string
  onHand: number
  reserved: number
  available: number
  lowStockThreshold: number
  status: string
}

interface BackInStockWaiting {
  id: string
  variantLabel: string
  channel: string
  contact: string
  whatsappUrl: string | null
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function AtelierStockPage() {
  const [items, setItems] = useState<StockItem[]>([])
  const [waiting, setWaiting] = useState<BackInStockWaiting[]>([])
  const [selectedVariantId, setSelectedVariantId] = useState('')
  const [mode, setMode] = useState<'production' | 'adjust' | 'loss'>('production')
  const [lotCode, setLotCode] = useState(`LOT-${todayIso().replace(/-/g, '')}-01`)
  const [qty, setQty] = useState(10)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const res = await fetch('/api/admin/inventory', { cache: 'no-store' })
    if (!res.ok) return
    const json = (await res.json()) as {
      items?: StockItem[]
      waitingBackInStock?: BackInStockWaiting[]
    }
    const list = json.items ?? []
    setItems(list)
    setWaiting(json.waitingBackInStock ?? [])
    setSelectedVariantId((prev) => prev || list[0]?.variantId || '')
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedVariantId) return
    setBusy(true)
    setMessage(null)
    setError(null)
    try {
      const payload =
        mode === 'production'
          ? {
              action: 'production',
              variantId: selectedVariantId,
              lotCode: lotCode.trim(),
              quantity: qty,
              producedOn: todayIso(),
            }
          : mode === 'adjust'
            ? {
                action: 'adjust',
                variantId: selectedVariantId,
                countedOnHand: qty,
                reason: reason.trim(),
              }
            : {
                action: 'loss',
                variantId: selectedVariantId,
                quantity: qty,
                reason: reason.trim(),
              }

      const res = await fetch('/api/admin/inventory/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Opération refusée.')
        return
      }
      setMessage('Mouvement de stock enregistré.')
      setLotCode(`LOT-${todayIso().replace(/-/g, '')}-${String(Math.floor(Math.random() * 90 + 10))}`)
      setReason('')
      await reload()
    } catch {
      setError('Connexion interrompue.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl text-[var(--color-aubergine)]">Stock &amp; fabrication</h1>
        <p className="text-sm text-[var(--color-encre-douce)]">
          Les niveaux physique et réservé sont en lecture seule : chaque mouvement est tracé dans le
          journal de stock.
        </p>
      </div>

      {/* Formulaire opération stock */}
      <form
        onSubmit={handleSubmit}
        className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-5 space-y-4"
      >
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'production', label: 'Nouvelle fabrication' },
            { id: 'adjust', label: 'Inventaire / correction' },
            { id: 'loss', label: 'Casse / perte' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id as 'production' | 'adjust' | 'loss')}
              className={`touch-target rounded-[4px] border px-4 py-2 text-sm font-medium ${
                mode === tab.id
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-[var(--color-karite)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium">Variante</label>
            <select
              required
              value={selectedVariantId}
              onChange={(e) => setSelectedVariantId(e.target.value)}
              data-testid="stock-variant-select"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            >
              {items.map((item) => (
                <option key={item.variantId} value={item.variantId}>
                  {item.productName} ({item.formatLabel}) — dispo : {item.available} / phys :{' '}
                  {item.onHand}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium">
              {mode === 'adjust' ? 'Quantité physique comptée' : 'Quantité'}
            </label>
            <input
              type="number"
              min={mode === 'adjust' ? 0 : 1}
              required
              value={qty}
              onChange={(e) => setQty(Number(e.target.value))}
              data-testid="stock-qty-input"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        {mode === 'production' ? (
          <div>
            <label className="block text-sm font-medium">Code de lot</label>
            <input
              type="text"
              required
              value={lotCode}
              onChange={(e) => setLotCode(e.target.value)}
              data-testid="stock-lot-input"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            />
          </div>
        ) : (
          <div>
            <label className="block text-sm font-medium">Motif obligatoire</label>
            <input
              type="text"
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            />
          </div>
        )}

        {message && (
          <p role="status" data-testid="stock-success" className="text-sm font-medium text-[var(--color-succes)]">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          data-testid="stock-submit-btn"
          className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)] disabled:opacity-50"
        >
          {busy ? 'Enregistrement…' : 'Enregistrer le mouvement'}
        </button>
      </form>

      {/* Tableau lecture seule */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">Niveaux actuels</h2>
        <div className="overflow-x-auto rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)]">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--color-pierre)] bg-[var(--color-lin)] text-left text-xs uppercase text-[var(--color-encre-douce)]">
                <th className="p-3">Produit / Format</th>
                <th className="p-3 text-right">Physique</th>
                <th className="p-3 text-right">Réservé</th>
                <th className="p-3 text-right">Disponible</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.variantId} className="border-b border-[var(--color-pierre)]/60">
                  <td className="p-3">
                    <p className="font-medium">{item.productName}</p>
                    <p className="text-xs text-[var(--color-encre-douce)]">
                      {item.formatLabel} · {item.sku}
                    </p>
                  </td>
                  <td className="p-3 text-right">{item.onHand}</td>
                  <td className="p-3 text-right">{item.reserved}</td>
                  <td
                    className={`p-3 text-right font-medium ${
                      item.available <= 0
                        ? 'text-[var(--color-alerte)]'
                        : 'text-[var(--color-succes)]'
                    }`}
                  >
                    {item.available}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Demandes retour en stock (WhatsApp manuel §9.4) */}
      {waiting.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            Alertes retour en stock en attente ({waiting.length})
          </h2>
          <ul className="space-y-2">
            {waiting.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-3 text-sm"
              >
                <span>
                  <strong>{w.variantLabel}</strong> — {w.channel} : {w.contact}
                </span>
                <div className="flex gap-2">
                  {w.whatsappUrl && (
                    <a
                      href={w.whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-[4px] bg-[var(--color-aubergine)] px-3 py-1.5 text-xs text-[var(--color-karite)]"
                    >
                      Prévenir sur WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch('/api/admin/inventory/actions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'mark_back_in_stock_notified',
                          requestId: w.id,
                        }),
                      })
                      await reload()
                    }}
                    className="rounded-[4px] border border-[var(--color-pierre)] px-3 py-1.5 text-xs"
                  >
                    Marquer prévenu
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
