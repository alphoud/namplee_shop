'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from '../CartProvider'

export function AccountNav() {
  const pathname = usePathname()
  const router = useRouter()
  const t = useTranslations('account')
  const { refreshCart } = useCart()
  const [loggingOut, setLoggingOut] = useState(false)

  const links = [
    { href: '/compte', label: t('navOverview'), exact: true },
    { href: '/compte/commandes', label: t('navOrders'), exact: false },
    { href: '/compte/proches', label: t('navRecipients'), exact: false },
    { href: '/compte/parametres', label: t('navSettings'), exact: false },
  ]

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await fetch('/api/account/logout', { method: 'POST' })
      await refreshCart()
      router.push('/compte/connexion')
      router.refresh()
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <nav
      aria-label="Navigation espace cliente"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-pierre)] pb-4"
    >
      <div className="flex flex-wrap gap-2">
        {links.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`touch-target inline-flex items-center rounded-[4px] border px-4 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-[var(--color-lin)]/60 text-[var(--color-encre)] hover:border-[var(--color-aubergine)]'
              }`}
            >
              {item.label}
            </Link>
          )
        })}
      </div>

      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        data-testid="account-logout-btn"
        className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2 text-xs font-medium text-[var(--color-encre-douce)] hover:border-[var(--color-alerte)] hover:text-[var(--color-alerte)] disabled:opacity-60"
      >
        {loggingOut ? t('loggingOut') : t('logout')}
      </button>
    </nav>
  )
}
