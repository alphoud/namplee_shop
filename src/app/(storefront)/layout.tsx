import '@fontsource-variable/fraunces'
import '@fontsource-variable/albert-sans'
import type { Metadata } from 'next'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getMessages } from 'next-intl/server'
import React from 'react'
import { AssistantLauncher } from '@/components/storefront/assistant/AssistantLauncher'
import { CartDrawer } from '@/components/storefront/CartDrawer'
import { CartProvider } from '@/components/storefront/CartProvider'
import { Footer } from '@/components/storefront/Footer'
import { Header } from '@/components/storefront/Header'
import { ServiceWorkerRegistrar } from '@/components/storefront/ServiceWorkerRegistrar'
import { getContainer } from '@/config/container'
import './globals.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: {
    default: "Namp'lee — Chantilly de karité artisanale à Dakar",
    template: "%s · Namp'lee",
  },
  description:
    'Cosmétiques artisanaux à base de beurre de karité pur fouetté à la main à Dakar. Livraison à Dakar et ses environs jusqu’à Thiès.',
  openGraph: {
    siteName: "Namp'lee",
    locale: 'fr_SN',
    type: 'website',
  },
}

async function loadHeaderFooterConfig() {
  try {
    const payload = await getContainer().getPayloadClient()
    const [shop, biz] = await Promise.all([
      payload.findGlobal({ slug: 'shop_settings', overrideAccess: true }) as Promise<{
        announcement_bar?: string | null
        opening_hours?: string | null
        assistant_enabled?: boolean | null
        assistant_persona_name?: string | null
      }>,
      payload.findGlobal({ slug: 'business_profile', overrideAccess: true }) as Promise<{
        phones?: Array<{ phone_e164: string }>
      }>,
    ])
    const phones = (biz.phones ?? []).map((p) => p.phone_e164).filter(Boolean)
    return {
      announcement: shop.announcement_bar || 'Livraison à Dakar en 24–48 h · Offerte dès 10 000 F CFA',
      openingHours: shop.opening_hours ?? null,
      phones: phones.length > 0 ? phones : ['+221 76 021 00 00', '+221 78 192 71 71'],
      assistantEnabled: Boolean(shop.assistant_enabled),
      assistantPersonaName: shop.assistant_persona_name?.trim() || 'Arame',
    }
  } catch {
    return {
      announcement: 'Livraison à Dakar en 24–48 h · Offerte dès 10 000 F CFA',
      openingHours: 'Lundi–samedi, 8 h–20 h',
      phones: ['+221 76 021 00 00', '+221 78 192 71 71'],
      assistantEnabled: false,
      assistantPersonaName: 'Arame',
    }
  }
}

export default async function StorefrontLayout({ children }: { children: React.ReactNode }) {
  const [locale, messages, chrome] = await Promise.all([
    getLocale(),
    getMessages(),
    loadHeaderFooterConfig(),
  ])

  return (
    <html lang={locale}>
      <body className="flex min-h-screen flex-col antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <CartProvider>
            <ServiceWorkerRegistrar />
            <Header
              announcement={chrome.announcement}
              wolofEnabled={process.env.WOLOF_ENABLED === 'true'}
            />
            <main id="contenu-principal" className="flex-1">
              {children}
            </main>
            <Footer phones={chrome.phones} openingHours={chrome.openingHours} />
            <CartDrawer />
            {chrome.assistantEnabled && (
              <AssistantLauncher personaName={chrome.assistantPersonaName} />
            )}
          </CartProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
