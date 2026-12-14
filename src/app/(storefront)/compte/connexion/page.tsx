import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import React from 'react'
import { LoginForm } from '@/components/storefront/account/LoginForm'
import { getContainer } from '@/config/container'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Connexion',
  robots: { index: false, follow: false },
}

export default async function CompteConnexionPage() {
  const [t, reqHeaders] = await Promise.all([getTranslations('account'), headers()])
  const session = await getContainer().customerAuth.getSession(reqHeaders)
  if (session) {
    redirect('/compte')
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12 md:py-16 space-y-6">
      <div>
        <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('loginTitle')}</h1>
        <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{t('loginSubtitle')}</p>
      </div>
      <LoginForm />
    </div>
  )
}
