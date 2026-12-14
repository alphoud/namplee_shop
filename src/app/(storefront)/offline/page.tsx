import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import React from 'react'

export const metadata: Metadata = {
  title: 'Hors ligne',
  robots: { index: false, follow: false },
}

export default async function OfflinePage() {
  const t = await getTranslations('offline')

  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-5">
      <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('title')}</h1>
      <p className="text-base text-[var(--color-encre-douce)]">{t('body')}</p>
      <Link
        href="/"
        className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
      >
        {t('retry')}
      </Link>
    </div>
  )
}
