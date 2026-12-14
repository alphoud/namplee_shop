'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { WolofPhrase } from './WolofPhrase'

export function ConfirmOrderButton({
  orderNumber,
  token,
}: {
  readonly orderNumber: string
  readonly token: string
}) {
  const t = useTranslations('confirm')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleConfirm() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/orders/confirm/${encodeURIComponent(orderNumber)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const json = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Impossible de confirmer la commande.')
        return
      }
      setDone(true)
    } catch {
      setError('Connexion interrompue. Veuillez réessayer.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div
        role="status"
        data-testid="confirm-success"
        className="rounded-[6px] border border-[var(--color-succes)] bg-[var(--color-lin)] p-5 space-y-3"
      >
        <h2 className="font-display text-2xl text-[var(--color-succes)]">
          {t('confirmedSuccessTitle')}
        </h2>
        <p className="text-sm text-[var(--color-encre)]">{t('confirmedSuccessBody')}</p>
        <Link
          href="/suivi"
          className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
        >
          {t('trackCta')}
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-[var(--color-alerte)]">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleConfirm()}
        data-testid="confirm-order-submit"
        className="touch-target flex w-full items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-4 text-base font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95 disabled:opacity-50"
      >
        {busy ? (
          t('confirming')
        ) : (
          <span>
            <WolofPhrase>{t('ctaWolof')}</WolofPhrase>
            {t('ctaRest')}
          </span>
        )}
      </button>
    </div>
  )
}
