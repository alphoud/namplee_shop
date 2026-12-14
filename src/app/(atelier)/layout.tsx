import '@fontsource-variable/fraunces'
import '@fontsource-variable/albert-sans'
import type { Metadata } from 'next'
import React from 'react'
import '@/app/(storefront)/globals.css'

export const metadata: Metadata = {
  title: "Atelier Namp'lee",
  robots: { index: false, follow: false },
}

export default function AtelierRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-[var(--color-karite)] text-[var(--color-encre)] antialiased">
        {children}
      </body>
    </html>
  )
}
