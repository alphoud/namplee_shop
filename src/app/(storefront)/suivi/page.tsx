'use client'

import { useTranslations } from 'next-intl'
import React, { useState } from 'react'

interface TrackingResponse {
  readonly orderNumber: string
  readonly status: string
  readonly buyerFirstName: string
  readonly recipientFirstName: string
  readonly isForSomeoneElse: boolean
  readonly deliveryCommune: string
  readonly totalFormatted: string
  readonly placedAt: string
  readonly timeline: ReadonlyArray<{
    readonly id: string
    readonly type: string
    readonly toStatus: string | null
    readonly createdAt: string
  }>
}

export default function SuiviPage() {
  const t = useTranslations('track')
  const [orderNumber, setOrderNumber] = useState('')
  const [phone, setPhone] = useState('+221 ')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<TrackingResponse | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setData(null)
    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: orderNumber.trim(), phone: phone.trim() }),
      })
      const json = (await res.json()) as TrackingResponse & { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? 'Commande introuvable.')
        return
      }
      setData(json)
    } catch {
      setError('Connexion interrompue. Veuillez réessayer.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 md:px-6 md:py-14">
      <h1 className="font-display text-4xl text-[var(--color-aubergine)]">{t('title')}</h1>
      <p className="mt-2 text-base text-[var(--color-encre-douce)]">{t('subtitle')}</p>

      <form
        onSubmit={handleSubmit}
        className="mt-8 space-y-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-6"
      >
        <div>
          <label htmlFor="track-order-number" className="block text-sm font-medium">
            {t('orderNumberLabel')}
          </label>
          <input
            id="track-order-number"
            type="text"
            required
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            placeholder={t('orderNumberPlaceholder')}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
          />
        </div>

        <div>
          <label htmlFor="track-phone" className="block text-sm font-medium">
            {t('phoneLabel')}
          </label>
          <input
            id="track-phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t('phonePlaceholder')}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)] disabled:opacity-50"
        >
          {loading ? t('loading') : t('submit')}
        </button>
      </form>

      {data && (
        <section className="mt-8 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
              {data.orderNumber}
            </h2>
            <span className="badge-parallelogram bg-[var(--color-aubergine)] px-3 py-1 text-xs font-medium text-[var(--color-karite)]">
              <span>{t(`status.${data.status}` as Parameters<typeof t>[0])}</span>
            </span>
          </div>

          <p className="text-sm text-[var(--color-encre-douce)]">
            {data.isForSomeoneElse
              ? `Pour ${data.recipientFirstName} · ${data.deliveryCommune}`
              : `${data.buyerFirstName} · ${data.deliveryCommune}`}{' '}
            · <strong>{data.totalFormatted}</strong>
          </p>

          <ol className="space-y-3 border-l-2 border-[var(--color-fil-or)] pl-4 pt-2">
            {data.timeline.map((evt) => (
              <li key={evt.id} className="text-sm">
                <p className="font-medium text-[var(--color-encre)]">
                  {evt.toStatus
                    ? t(`status.${evt.toStatus}` as Parameters<typeof t>[0])
                    : evt.type}
                </p>
                <p className="text-xs text-[var(--color-encre-douce)]">
                  {new Date(evt.createdAt).toLocaleString('fr-SN', { timeZone: 'Africa/Dakar' })}
                </p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
