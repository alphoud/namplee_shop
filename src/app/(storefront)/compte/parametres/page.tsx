import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { AccountNav } from '@/components/storefront/account/AccountNav'
import { AccountSettingsClient } from '@/components/storefront/account/AccountSettingsClient'
import { getContainer } from '@/config/container'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Paramètres & confidentialité',
  robots: { index: false, follow: false },
}

export default async function CompteParametresPage() {
  const [t, reqHeaders] = await Promise.all([getTranslations('account'), headers()])
  const container = getContainer()
  const session = await container.customerAuth.getSession(reqHeaders)
  if (!session) {
    redirect('/compte/connexion')
  }

  const overview = await container.customerAccountService.getOverview(session)
  const profile = overview.ok ? overview.value.profile : null

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14 space-y-8">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">
          {t('settingsTitle')}
        </h1>
        <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{t('settingsSubtitle')}</p>
      </div>

      <AccountNav />

      <AccountSettingsClient
        initialEmailOptIn={profile?.marketingEmailOptIn ?? false}
        initialWhatsappOptIn={profile?.marketingWhatsappOptIn ?? false}
      />
    </div>
  )
}
