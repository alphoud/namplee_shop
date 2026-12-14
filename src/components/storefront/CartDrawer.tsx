'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React, { useEffect } from 'react'
import { useCart } from './CartProvider'

function formatXof(amount: number): string {
  return `${new Intl.NumberFormat('fr-SN', { maximumFractionDigits: 0 }).format(amount).replace(/\u202f|\u00a0/g, ' ')} F CFA`
}

export function CartDrawer() {
  const t = useTranslations('cart')
  const { cart, isOpen, isLoading, error, closeDrawer, setItemQuantity } = useCart()

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, closeDrawer])

  if (!isOpen) return null

  const threshold = 10000
  const progressPct = Math.min(100, Math.round((cart.subtotalXof / threshold) * 100))

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#221b24]/40"
      role="dialog"
      aria-modal="true"
      aria-label={t('title')}
    >
      <div className="fixed inset-0" onClick={closeDrawer} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-[var(--color-karite)] border-l border-[var(--color-pierre)]">
        <div className="flex items-center justify-between border-b border-[var(--color-pierre)] px-5 py-4">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">{t('title')}</h2>
          <button
            type="button"
            onClick={closeDrawer}
            className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-pierre)] px-3 text-sm text-[var(--color-encre)] hover:bg-[var(--color-lin)]"
            aria-label={t('close')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Jauge livraison offerte soulignée au filet d'or (§14.6) */}
        <div className="border-b border-[var(--color-pierre)] bg-[var(--color-lin)] px-5 py-3">
          <p className="text-sm text-[var(--color-encre)]">
            {(cart.freeShippingRemainingXof ?? 0) === 0 && cart.subtotalXof > 0
              ? t('freeShippingUnlocked')
              : t('freeShippingProgress', {
                  remaining: formatXof(cart.freeShippingRemainingXof ?? threshold),
                })}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-pierre)]">
            <div
              className="h-full bg-[var(--color-fil-or)] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <p
              role="alert"
              className="mb-4 rounded-[4px] border border-[var(--color-alerte)] bg-[var(--color-lin)] px-3 py-2 text-sm text-[var(--color-alerte)]"
            >
              {error}
            </p>
          )}

          {cart.lines.length === 0 ? (
            <div className="py-12 text-center">
              <p className="font-display text-xl text-[var(--color-aubergine)]">{t('emptyTitle')}</p>
              <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{t('emptyBody')}</p>
              <Link
                href="/boutique"
                onClick={closeDrawer}
                className="touch-target mt-6 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
              >
                {t('emptyCta')}
              </Link>
            </div>
          ) : (
            <ul className="space-y-4">
              {cart.lines.map((line) => (
                <li
                  key={line.variantId}
                  className="flex flex-col gap-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-lg leading-snug text-[var(--color-encre)]">
                        {line.productName}
                      </p>
                      <p className="text-sm text-[var(--color-encre-douce)]">
                        {line.formatLabel} · {line.unitPriceFormatted}
                      </p>
                    </div>
                    <p className="font-display text-base text-[var(--color-aubergine)] whitespace-nowrap">
                      {line.lineTotalFormatted}
                    </p>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)]">
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => void setItemQuantity(line.variantId, line.quantity - 1)}
                        className="touch-target inline-flex items-center justify-center px-3 text-lg text-[var(--color-encre)] disabled:opacity-40"
                        aria-label={`Réduire la quantité de ${line.productName}`}
                      >
                        −
                      </button>
                      <span className="min-w-[2rem] text-center text-sm font-medium">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => void setItemQuantity(line.variantId, line.quantity + 1)}
                        className="touch-target inline-flex items-center justify-center px-3 text-lg text-[var(--color-encre)] disabled:opacity-40"
                        aria-label={`Augmenter la quantité de ${line.productName}`}
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => void setItemQuantity(line.variantId, 0)}
                      className="text-sm text-[var(--color-encre-douce)] underline hover:text-[var(--color-alerte)]"
                    >
                      {t('remove')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {cart.lines.length > 0 && (
          <div className="border-t border-[var(--color-fil-or)] bg-[var(--color-karite)] px-5 py-4 space-y-3">
            <div className="flex items-center justify-between text-base">
              <span className="text-[var(--color-encre-douce)]">{t('subtotal')}</span>
              <span className="font-display text-xl text-[var(--color-aubergine)]">
                {cart.subtotalFormatted}
              </span>
            </div>
            <p className="text-xs text-[var(--color-encre-douce)]">{t('stockNotice')}</p>
            <div className="flex flex-col gap-2">
              <Link
                href="/commande"
                onClick={closeDrawer}
                className="touch-target flex w-full items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-3 text-base font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95"
              >
                {t('checkoutCta')}
              </Link>
              <Link
                href="/panier"
                onClick={closeDrawer}
                className="touch-target flex w-full items-center justify-center rounded-[4px] border border-[var(--color-pierre)] px-5 py-2.5 text-sm text-[var(--color-encre)] hover:bg-[var(--color-lin)]"
              >
                {t('title')}
              </Link>
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}
