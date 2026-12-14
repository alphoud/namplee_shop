'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'

const LazyAssistantPanel = dynamic(
  () => import('./AssistantPanel').then((m) => m.AssistantPanel),
  { ssr: false },
)

export function AssistantLauncher({ personaName }: { readonly personaName: string }) {
  const t = useTranslations('assistant')
  const [open, setOpen] = useState(false)

  if (open) {
    return <LazyAssistantPanel personaName={personaName} onClose={() => setOpen(false)} />
  }

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      data-testid="assistant-launcher"
      className="touch-target fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-[var(--color-fil-or)] bg-[var(--color-aubergine)] px-5 py-3 text-sm font-medium text-[var(--color-karite)] shadow-md transition-transform hover:scale-[1.02]"
    >
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 rounded-full bg-[var(--color-fil-or)]"
      />
      <span>{t('launcherLabel', { name: personaName })}</span>
    </button>
  )
}
