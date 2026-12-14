'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React from 'react'
import { useCart } from '@/components/storefront/CartProvider'

export default function PanierPage() {
  const t = useTranslations('cart')
  const { cart, isLoading, error, setItemQuantity } = useCart()

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14">
      <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('title')}</h1>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-[4px] border border-[var(--color-alerte)] bg-[var(--color-lin)] px-4 py-3 text-sm text-[var(--color-alerte)]"
        >
          {error}
        </p>
      )}

      {cart.lines.length === 0 ? (
        <div className="mt-8 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-10 text-center">
          <p className="font-display text-2xl text-[var(--color-aubergine)]">{t('emptyTitle')}</p>
          <p className="mt-2 text-base text-[var(--color-encre-douce)]">{t('emptyBody')}</p>
          <Link
            href="/boutique"
            className="touch-target mt-6 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)]"
          >
            {t('emptyCta')}
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 md:grid-cols-12">
          <ul className="space-y-4 md:col-span-7">
            {cart.lines.map((line) => (
              <li
                key={line.variantId}
                className="flex flex-col gap-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-xl text-[var(--color-encre)]">
                      {line.productName}
                    </p>
                    <p className="text-sm text-[var(--color-encre-douce)]">
                      {line.formatLabel} · {line.unitPriceFormatted}
                    </p>
                  </div>
                  <p className="font-display text-lg text-[var(--color-aubergine)]">
                    {line.lineTotalFormatted}
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => void setItemQuantity(line.variantId, line.quantity - 1)}
                      className="touch-target px-3 text-lg"
                      aria-label={`Réduire ${line.productName}`}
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
                      className="touch-target px-3 text-lg"
                      aria-label={`Augmenter ${line.productName}`}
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

          <aside className="h-fit space-y-4 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-6 md:col-span-5">
            <div className="flex justify-between text-base">
              <span className="text-[var(--color-encre-douce)]">{t('subtotal')}</span>
              <span className="font-display text-xl text-[var(--color-aubergine)]">
                {cart.subtotalFormatted}
              </span>
            </div>
            <div className="flex justify-between text-sm text-[var(--color-encre-douce)]">
              <span>{t('shipping')}</span>
              <span>{t('shippingAtCheckout')}</span>
            </div>
            <p className="text-xs text-[var(--color-encre-douce)]">{t('serverPriceNote')}</p>
            <Link
              href="/commande"
              className="touch-target flex w-full items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3.5 text-base font-medium text-[var(--color-karite)]"
            >
              {t('checkoutCta')}
            </Link>
            <Link
              href="/boutique"
              className="block text-center text-sm text-[var(--color-aubergine)] underline"
            >
              {t('continueShopping')}
            </Link>
          </aside>
        </div>
      )}
    </div>
  )
}
