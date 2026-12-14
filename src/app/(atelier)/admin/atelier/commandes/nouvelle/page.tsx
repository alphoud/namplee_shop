'use client'

import { useRouter } from 'next/navigation'
import React, { useEffect, useState } from 'react'

interface VariantOption {
  variantId: string
  productName: string
  formatLabel: string
  available: number
}

export default function AtelierNewOrderPage() {
  const router = useRouter()
  const [variants, setVariants] = useState<VariantOption[]>([])
  const [variantId, setVariantId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [channel, setChannel] = useState<'phone' | 'whatsapp' | 'admin'>('whatsapp')
  const [buyerName, setBuyerName] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('+221 ')
  const [deliveryZoneId, setDeliveryZoneId] = useState('DKR')
  const [deliveryCommune, setDeliveryCommune] = useState('Plateau')
  const [deliveryNeighborhood, setDeliveryNeighborhood] = useState('')
  const [deliveryLandmark, setDeliveryLandmark] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/inventory', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { items?: VariantOption[] } | null) => {
        const list = json?.items ?? []
        setVariants(list)
        if (list[0]) setVariantId(list[0].variantId)
      })
      .catch(() => undefined)
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          lines: [{ variantId, quantity }],
          buyerName,
          buyerPhone,
          isForSomeoneElse: false,
          deliveryZoneId,
          deliveryCommune,
          deliveryNeighborhood,
          deliveryLandmark,
          payer: 'buyer',
          paymentMethod: 'cash_on_delivery',
          paymentTiming: 'on_delivery',
        }),
      })
      const json = (await res.json()) as { order?: { id: string }; error?: { message?: string } }
      if (!res.ok || !json.order) {
        setError(json.error?.message ?? 'Erreur lors de la création.')
        return
      }
      router.push(`/admin/atelier/commandes/${json.order.id}`)
    } catch {
      setError('Connexion interrompue.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="font-display text-3xl text-[var(--color-aubergine)]">
        Nouvelle commande (téléphone / WhatsApp)
      </h1>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6"
      >
        <div>
          <label className="block text-sm font-medium">Canal</label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'phone' | 'whatsapp' | 'admin')}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
          >
            <option value="whatsapp">WhatsApp</option>
            <option value="phone">Téléphone</option>
            <option value="admin">Atelier (sur place)</option>
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium">Produit / variante</label>
            <select
              required
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
            >
              {variants.map((v) => (
                <option key={v.variantId} value={v.variantId}>
                  {v.productName} ({v.formatLabel}) — dispo : {v.available}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium">Quantité</label>
            <input
              type="number"
              min={1}
              max={20}
              required
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium">Nom du client</label>
          <input
            type="text"
            required
            value={buyerName}
            onChange={(e) => setBuyerName(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Téléphone (+221)</label>
          <input
            type="tel"
            required
            value={buyerPhone}
            onChange={(e) => setBuyerPhone(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">Code zone</label>
            <input
              type="text"
              required
              value={deliveryZoneId}
              onChange={(e) => setDeliveryZoneId(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Commune</label>
            <input
              type="text"
              required
              value={deliveryCommune}
              onChange={(e) => setDeliveryCommune(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium">Quartier</label>
          <input
            type="text"
            required
            value={deliveryNeighborhood}
            onChange={(e) => setDeliveryNeighborhood(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Point de repère</label>
          <input
            type="text"
            required
            value={deliveryLandmark}
            onChange={(e) => setDeliveryLandmark(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)] disabled:opacity-50"
        >
          {busy ? 'Création…' : 'Enregistrer la commande confirmée'}
        </button>
      </form>
    </div>
  )
}
