'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface PromoItem {
  readonly id: string
  readonly code: string
  readonly label: string
  readonly discountType: 'percentage_bps' | 'fixed_xof'
  readonly discountValue: number
  readonly minSubtotalXof: number
  readonly maxDiscountXof: number | null
  readonly usageLimit: number | null
  readonly usageCount: number
  readonly perCustomerLimit: number
  readonly active: boolean
}

export default function AtelierPromotionsPage() {
  const [promos, setPromos] = useState<PromoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [label, setLabel] = useState('')
  const [discountType, setDiscountType] = useState<'percentage_bps' | 'fixed_xof'>('percentage_bps')
  const [discountValue, setDiscountValue] = useState('1000')
  const [minSubtotalXof, setMinSubtotalXof] = useState('0')
  const [usageLimit, setUsageLimit] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/promotions', { cache: 'no-store' })
      const json = (await res.json()) as { promotions?: PromoItem[]; error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Accès refusé.')
      } else {
        setPromos(json.promotions ?? [])
      }
    } catch {
      setError('Impossible de charger les promotions.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          label,
          discountType,
          discountValue: Number.parseInt(discountValue, 10),
          minSubtotalXof: Number.parseInt(minSubtotalXof, 10) || 0,
          usageLimit: usageLimit.trim() ? Number.parseInt(usageLimit, 10) : null,
          perCustomerLimit: 1,
          active: true,
        }),
      })
      const json = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Erreur lors de la création.')
      } else {
        setCode('')
        setLabel('')
        await load()
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleToggle(id: string, nextActive: boolean) {
    await fetch('/api/admin/promotions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, active: nextActive }),
    })
    await load()
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--color-fil-or)] pb-4">
        <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
          Croissance · Calcul serveur XOF (R1 / R4)
        </p>
        <h1 className="font-display text-3xl text-[var(--color-aubergine)]">
          Codes avantage &amp; promotions
        </h1>
      </div>

      {error && (
        <div className="rounded-[6px] border border-[var(--color-alerte)] bg-[var(--color-alerte)]/10 p-3 text-sm text-[var(--color-alerte)]">
          {error}
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="grid gap-4 rounded-[6px] border border-[var(--color-pierre)] bg-white p-5 sm:grid-cols-2 lg:grid-cols-3"
      >
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Code (ex. BIENVENUE10)
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          />
        </label>
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Libellé
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          />
        </label>
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Type de remise
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'percentage_bps' | 'fixed_xof')}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          >
            <option value="percentage_bps">Pourcentage (en bps : 1000 = 10 %)</option>
            <option value="fixed_xof">Montant fixe (F CFA entier)</option>
          </select>
        </label>
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Valeur (bps ou F CFA)
          <input
            type="number"
            min={1}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            required
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          />
        </label>
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Minimum d&apos;achat (F CFA)
          <input
            type="number"
            min={0}
            value={minSubtotalXof}
            onChange={(e) => setMinSubtotalXof(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          />
        </label>
        <label className="text-xs font-medium text-[var(--color-encre-douce)]">
          Quota global (vide = illimité)
          <input
            type="number"
            min={1}
            value={usageLimit}
            onChange={(e) => setUsageLimit(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] px-3 py-2 text-sm text-[var(--color-encre)]"
          />
        </label>
        <div className="sm:col-span-2 lg:col-span-3">
          <button
            type="submit"
            disabled={saving}
            className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2 text-sm font-medium text-[var(--color-karite)] disabled:opacity-50"
          >
            {saving ? 'Création…' : 'Créer le code avantage'}
          </button>
        </div>
      </form>

      {loading ? (
        <p className="text-sm text-[var(--color-encre-douce)]">Chargement…</p>
      ) : promos.length === 0 ? (
        <p className="text-sm text-[var(--color-encre-douce)]">Aucun code avantage créé.</p>
      ) : (
        <ul className="space-y-3">
          {promos.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--color-pierre)] bg-white p-4 text-sm"
            >
              <div>
                <p className="font-semibold text-[var(--color-aubergine)]">
                  {p.code} — {p.label}
                </p>
                <p className="text-xs text-[var(--color-encre-douce)]">
                  {p.discountType === 'percentage_bps'
                    ? `${(p.discountValue / 100).toFixed(0)} %`
                    : `${p.discountValue} F CFA`}{' '}
                  · Min {p.minSubtotalXof} F CFA · Utilisations : {p.usageCount}
                  {p.usageLimit !== null ? ` / ${p.usageLimit}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggle(p.id, !p.active)}
                className="touch-target rounded-[4px] border border-[var(--color-pierre)] px-3 py-1.5 text-xs font-medium"
              >
                {p.active ? 'Désactiver' : 'Réactiver'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
