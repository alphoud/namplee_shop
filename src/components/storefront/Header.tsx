'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import React from 'react'
import { useCart } from './CartProvider'
import { NampleeBadgeLogo } from './NampleeBadgeLogo'

export function Header({
  announcement,
  wolofEnabled = false,
}: {
  readonly announcement?: string | null
  readonly wolofEnabled?: boolean
}) {
  const tNav = useTranslations('nav')
  const tBrand = useTranslations('brand')
  const currentLocale = useLocale()
  const router = useRouter()
  const { cart, openDrawer } = useCart()

  async function switchLocale(nextLocale: 'fr' | 'wo') {
    await fetch('/api/locale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: nextLocale }),
    })
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--color-pierre)] bg-[var(--color-karite)]/95">
      <a
        href="#contenu-principal"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-[4px] focus:bg-[var(--color-aubergine)] focus:px-4 focus:py-2 focus:text-[var(--color-karite)]"
      >
        {tNav('skipToContent')}
      </a>

      {announcement && (
        <div className="border-b border-[var(--color-fil-or)] bg-[var(--color-aubergine)] px-4 py-2 text-center text-[13px] tracking-wide text-[var(--color-karite)]">
          {announcement}
        </div>
      )}

      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 md:px-6">
        <Link href="/" className="inline-flex items-center" aria-label={tBrand('logoAriaLabel')}>
          <NampleeBadgeLogo height={36} showWordmark ariaLabel={tBrand('logoAriaLabel')} />
        </Link>

        <nav aria-label="Navigation principale" className="hidden items-center gap-7 md:flex">
          <Link
            href="/boutique"
            className="text-[15px] font-medium text-[var(--color-encre)] hover:text-[var(--color-aubergine)]"
          >
            {tNav('shop')}
          </Link>
          <Link
            href="/journal"
            className="text-[15px] text-[var(--color-encre-douce)] hover:text-[var(--color-aubergine)]"
          >
            {tNav('journal')}
          </Link>
          <Link
            href="/notre-histoire"
            className="text-[15px] text-[var(--color-encre-douce)] hover:text-[var(--color-aubergine)]"
          >
            {tNav('story')}
          </Link>
          <Link
            href="/suivi"
            className="text-[15px] text-[var(--color-encre-douce)] hover:text-[var(--color-aubergine)]"
          >
            {tNav('track')}
          </Link>
          <Link
            href="/faq"
            className="text-[15px] text-[var(--color-encre-douce)] hover:text-[var(--color-aubergine)]"
          >
            {tNav('faq')}
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          {wolofEnabled && (
            <button
              type="button"
              onClick={() => void switchLocale(currentLocale === 'wo' ? 'fr' : 'wo')}
              data-testid="header-locale-toggle"
              aria-label={currentLocale === 'wo' ? 'Passer en français' : 'Passer en wolof'}
              className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-aubergine)]"
            >
              {currentLocale === 'wo' ? 'FR' : 'WO'}
            </button>
          )}
          <Link
            href="/boutique"
            className="touch-target inline-flex items-center rounded-[4px] px-3 text-sm font-medium text-[var(--color-aubergine)] md:hidden"
          >
            {tNav('shop')}
          </Link>
          <Link
            href="/compte"
            data-testid="header-account-link"
            className="touch-target inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm font-medium text-[var(--color-encre)] transition-colors hover:border-[var(--color-aubergine)] hover:text-[var(--color-aubergine)]"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="4" />
              <path d="M5 20c1.5-3.5 4.2-5 7-5s5.5 1.5 7 5" strokeLinecap="round" />
            </svg>
            <span>{tNav('account')}</span>
          </Link>
          <button
            type="button"
            onClick={openDrawer}
            data-testid="header-cart-button"
            className="touch-target inline-flex items-center gap-2 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3.5 py-2 text-sm font-medium text-[var(--color-aubergine)] transition-colors hover:border-[var(--color-aubergine)]"
            aria-label={tNav('cartCount', { count: cart.itemCount })}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M6 8h12l-1 11H7L6 8Z" strokeLinejoin="round" />
              <path d="M9 8V6a3 3 0 0 1 6 0v2" strokeLinecap="round" />
            </svg>
            <span>{tNav('cart')}</span>
            <span
              data-testid="header-cart-count"
              className="badge-parallelogram bg-[var(--color-aubergine)] px-2 py-0.5 text-xs text-[var(--color-karite)]"
            >
              <span>{cart.itemCount}</span>
            </span>
          </button>
        </div>
      </div>
    </header>
  )
}
