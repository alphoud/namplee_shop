import type { Metadata } from 'next'
import React from 'react'
import { listActiveKbArticles } from '../_lib/storefront-data'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Questions fréquentes (FAQ)',
  description: 'Livraison Dakar et Thiès, paiement à la livraison, commande diaspora et conservation du karité.',
}

export default async function FaqPage() {
  const articles = await listActiveKbArticles().catch(() => [])

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 md:px-6 md:py-16 space-y-6">
      <h1 className="font-display text-4xl text-[var(--color-aubergine)]">Questions fréquentes</h1>
      <hr className="divider-gold" />

      <div className="space-y-3">
        {articles.map((a) => (
          <details
            key={a.key}
            open
            className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5"
          >
            <summary className="cursor-pointer font-display text-xl text-[var(--color-aubergine)]">
              {a.title}
            </summary>
            <p className="mt-2 text-base text-[var(--color-encre-douce)]">{a.body}</p>
          </details>
        ))}
      </div>
    </div>
  )
}
