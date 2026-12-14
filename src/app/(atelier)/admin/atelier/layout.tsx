import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import React from 'react'
import { requireAdminSession } from '@/app/api/admin/_lib/auth'

export const dynamic = 'force-dynamic'

export default async function AtelierLayout({ children }: { children: React.ReactNode }) {
  const hdrs = await headers()
  const auth = await requireAdminSession(hdrs, ['owner', 'manager', 'atelier'])
  if (!auth.ok) {
    redirect('/admin/login?redirect=%2Fadmin%2Fatelier')
  }

  const admin = auth.value

  return (
    <div className="min-h-screen bg-[var(--color-karite)] text-[var(--color-encre)]">
      <header className="sticky top-0 z-40 border-b border-[var(--color-fil-or)] bg-[var(--color-aubergine)] text-[var(--color-karite)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link href="/admin/atelier" className="font-display text-xl">
              Atelier Namp&apos;lee
            </Link>
            <span className="rounded-full border border-[var(--color-fil-or)] px-2.5 py-0.5 text-xs uppercase tracking-wider">
              {admin.role}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span>{admin.name}</span>
            <Link
              href="/admin"
              className="rounded-[4px] border border-[var(--color-karite)]/40 px-3 py-1.5 hover:bg-[var(--color-karite)]/10"
            >
              Catalogue &amp; CMS
            </Link>
          </div>
        </div>

        <nav
          aria-label="Navigation Atelier"
          className="mx-auto flex max-w-6xl gap-1 overflow-x-auto border-t border-[var(--color-karite)]/15 px-3 py-2 text-sm"
        >
          {[
            { href: '/admin/atelier', label: "Aujourd'hui" },
            { href: '/admin/atelier/commandes', label: 'Commandes' },
            { href: '/admin/atelier/commandes/nouvelle', label: '+ Commande' },
            { href: '/admin/atelier/stock', label: 'Stock' },
            { href: '/admin/atelier/caisse', label: 'Caisse livreurs' },
            ...(admin.role === 'owner' || admin.role === 'manager'
              ? [
                  { href: '/admin/atelier/ventes', label: 'Ventes' },
                  { href: '/admin/atelier/promotions', label: 'Promotions' },
                  { href: '/admin/atelier/avis', label: 'Avis' },
                ]
              : []),
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="touch-target inline-flex items-center whitespace-nowrap rounded-[4px] px-3.5 py-1.5 hover:bg-[var(--color-karite)]/15"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 md:px-6">{children}</main>
    </div>
  )
}
