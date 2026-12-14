'use client'

import { useTranslations } from 'next-intl'
import React, { useEffect, useState } from 'react'
import { useCart } from './CartProvider'
import { ParallelogramBadge, PriceTag } from './ParallelogramBadge'

export interface PurchaseVariantOption {
  readonly id: string
  readonly formatLabel: string
  readonly priceFormatted: string
  readonly compareAtFormatted: string | null
  readonly availability: 'in_stock' | 'low_stock' | 'out_of_stock'
  readonly available: number
}

export function ProductPurchaseIsland({
  variants,
  isNew,
}: {
  readonly variants: ReadonlyArray<PurchaseVariantOption>
  readonly isNew: boolean
}) {
  const tProd = useTranslations('product')
  const tShop = useTranslations('shop')
  const { setItemQuantity } = useCart()

  const [selectedId, setSelectedId] = useState(variants[0]?.id ?? '')
  const [liveMap, setLiveMap] = useState<
    Record<string, { status: 'in_stock' | 'low_stock' | 'out_of_stock'; available: number }>
  >(() =>
    Object.fromEntries(
      variants.map((v) => [v.id, { status: v.availability, available: v.available }]),
    ),
  )
  const [qty, setQty] = useState(1)
  const [adding, setAdding] = useState(false)
  const [addedBanner, setAddedBanner] = useState(false)

  // Formulaire retour en stock (§9.4)
  const [bisChannel, setBisChannel] = useState<'email' | 'whatsapp'>('email')
  const [bisContact, setBisContact] = useState('')
  const [bisConsent, setBisConsent] = useState(false)
  const [bisBusy, setBisBusy] = useState(false)
  const [bisSuccess, setBisSuccess] = useState(false)
  const [bisError, setBisError] = useState<string | null>(null)

  const variantIdsKey = variants.map((v) => v.id).join(',')

  useEffect(() => {
    if (!variantIdsKey) return
    let active = true
    fetch(`/api/availability?ids=${encodeURIComponent(variantIdsKey)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { availability?: Record<string, { status: 'in_stock' | 'low_stock' | 'out_of_stock'; available: number }> } | null) => {
        if (active && json?.availability) {
          setLiveMap((prev) => ({ ...prev, ...json.availability }))
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [variantIdsKey])

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0]
  if (!selected) return null

  const live = liveMap[selected.id] ?? {
    status: selected.availability,
    available: selected.available,
  }
  const isOutOfStock = live.status === 'out_of_stock' || live.available <= 0

  async function handleAdd() {
    if (!selected || isOutOfStock) return
    setAdding(true)
    const ok = await setItemQuantity(selected.id, qty, { openDrawer: true })
    setAdding(false)
    if (ok) {
      setAddedBanner(true)
      setTimeout(() => setAddedBanner(false), 2500)
    }
  }

  async function handleBackInStock(e: React.FormEvent) {
    e.preventDefault()
    if (!selected) return
    setBisBusy(true)
    setBisError(null)
    try {
      const res = await fetch('/api/back-in-stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          variantId: selected.id,
          channel: bisChannel,
          contact: bisContact.trim(),
          consentGranted: bisConsent,
        }),
      })
      const json = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setBisError(json.error?.message ?? 'Impossible d’enregistrer votre demande.')
      } else {
        setBisSuccess(true)
      }
    } catch {
      setBisError('Connexion interrompue. Veuillez réessayer.')
    } finally {
      setBisBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Badges parallélogrammes live */}
      <div className="flex flex-wrap gap-2">
        {isNew && !isOutOfStock && (
          <ParallelogramBadge tone="new">{tShop('badgeNew')}</ParallelogramBadge>
        )}
        {isOutOfStock ? (
          <ParallelogramBadge tone="out_of_stock">{tShop('badgeOutOfStock')}</ParallelogramBadge>
        ) : live.status === 'low_stock' ? (
          <ParallelogramBadge tone="low_stock">
            {tShop('badgeLowStock', { count: live.available })}
          </ParallelogramBadge>
        ) : (
          <ParallelogramBadge tone="in_stock">{tShop('badgeInStock')}</ParallelogramBadge>
        )}
      </div>

      {/* Prix & sélecteur de format */}
      <div className="space-y-3">
        <PriceTag
          formattedPrice={selected.priceFormatted}
          compareAtFormatted={selected.compareAtFormatted}
          size="lg"
        />

        {variants.length > 1 && (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-[var(--color-encre-douce)]">
              {tProd('formatLabel')}
            </p>
            <div className="flex flex-wrap gap-2">
              {variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedId(v.id)}
                  className={`touch-target rounded-[4px] border px-4 py-2 text-sm font-medium ${
                    v.id === selected.id
                      ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                      : 'border-[var(--color-pierre)] bg-[var(--color-lin)] text-[var(--color-encre)]'
                  }`}
                >
                  {v.formatLabel} · {v.priceFormatted}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Promesse livraison */}
      <p className="border-l-2 border-[var(--color-fil-or)] pl-3 text-sm text-[var(--color-encre-douce)]">
        {tProd('deliveryPromise')}
      </p>

      {/* Ajout panier ou formulaire Me prévenir (§10.2 bloc 7) */}
      {!isOutOfStock ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="touch-target px-3 text-lg"
                aria-label="Diminuer la quantité"
              >
                −
              </button>
              <span className="min-w-[2.5rem] text-center font-medium">{qty}</span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(10, q + 1))}
                className="touch-target px-3 text-lg"
                aria-label="Augmenter la quantité"
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={adding}
              onClick={() => void handleAdd()}
              data-testid="product-add-to-cart"
              className="touch-target flex-1 rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {adding ? tShop('adding') : addedBanner ? tProd('addedToCart') : tProd('addToCart')}
            </button>
          </div>

          {/* Barre collée en bas sur mobile (§10.2 bloc 7) */}
          <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-[var(--color-fil-or)] bg-[var(--color-karite)] px-4 py-3 md:hidden">
            <div>
              <p className="text-xs text-[var(--color-encre-douce)]">{selected.formatLabel}</p>
              <p className="font-display text-lg text-[var(--color-aubergine)]">
                {selected.priceFormatted}
              </p>
            </div>
            <button
              type="button"
              disabled={adding}
              onClick={() => void handleAdd()}
              className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              {tProd('addToCart')}
            </button>
          </div>
        </div>
      ) : (
        <section
          id="me-prevenir"
          className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-5 space-y-4"
        >
          <div>
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              {tProd('outOfStockTitle')}
            </h2>
            <p className="mt-1 text-sm text-[var(--color-encre-douce)]">{tProd('outOfStockBody')}</p>
          </div>

          {bisSuccess ? (
            <p
              role="status"
              data-testid="back-in-stock-success"
              className="rounded-[4px] border border-[var(--color-succes)] bg-[var(--color-karite)] px-4 py-3 text-sm font-medium text-[var(--color-succes)]"
            >
              {tProd('backInStockSuccess')}
            </p>
          ) : (
            <form onSubmit={handleBackInStock} className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBisChannel('email')}
                  className={`touch-target flex-1 rounded-[4px] border text-sm font-medium ${
                    bisChannel === 'email'
                      ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                      : 'border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
                  }`}
                >
                  {tProd('backInStockChannelEmail')}
                </button>
                <button
                  type="button"
                  onClick={() => setBisChannel('whatsapp')}
                  className={`touch-target flex-1 rounded-[4px] border text-sm font-medium ${
                    bisChannel === 'whatsapp'
                      ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                      : 'border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)]'
                  }`}
                >
                  {tProd('backInStockChannelWhatsapp')}
                </button>
              </div>

              <input
                type={bisChannel === 'email' ? 'email' : 'tel'}
                required
                value={bisContact}
                onChange={(e) => setBisContact(e.target.value)}
                data-testid="back-in-stock-contact"
                placeholder={
                  bisChannel === 'email'
                    ? tProd('backInStockContactPlaceholderEmail')
                    : tProd('backInStockContactPlaceholderWhatsapp')
                }
                className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
              />

              <label className="flex items-start gap-2.5 text-sm text-[var(--color-encre-douce)]">
                <input
                  type="checkbox"
                  required
                  checked={bisConsent}
                  onChange={(e) => setBisConsent(e.target.checked)}
                  data-testid="back-in-stock-consent"
                  className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{tProd('backInStockConsent')}</span>
              </label>

              {bisError && (
                <p role="alert" className="text-sm text-[var(--color-alerte)]">
                  {bisError}
                </p>
              )}

              <button
                type="submit"
                disabled={bisBusy}
                data-testid="back-in-stock-submit"
                className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-5 py-3 text-sm font-medium text-[var(--color-karite)] disabled:opacity-50"
              >
                {tProd('backInStockSubmit')}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  )
}
