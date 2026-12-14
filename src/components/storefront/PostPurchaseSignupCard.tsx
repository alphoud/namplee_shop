'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'

export function PostPurchaseSignupCard({
  orderNumber,
  initialName,
  initialPhoneE164,
  initialEmail,
}: {
  readonly orderNumber: string
  readonly initialName: string
  readonly initialPhoneE164: string
  readonly initialEmail: string | null
}) {
  const t = useTranslations('thankYou')
  const [name, setName] = useState(initialName)
  const [email, setEmail] = useState(initialEmail ?? '')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [created, setCreated] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const res = await fetch('/api/account/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: initialPhoneE164,
          email: email.trim() || null,
          password,
          linkOrderNumber: orderNumber,
        }),
      })
      const data = (await res.json()) as {
        error?: { message?: string }
        linkedOrder?: boolean
      }
      if (!res.ok) {
        setErrorMsg(data.error?.message ?? 'Impossible de créer le compte pour le moment.')
        return
      }
      setCreated(true)
    } catch {
      setErrorMsg('Amul solo — impossible de joindre le serveur. Réessayez.')
    } finally {
      setSubmitting(false)
    }
  }

  if (created) {
    return (
      <div
        data-testid="post-signup-success"
        className="rounded-[6px] border border-[var(--color-succes)] bg-[var(--color-lin)] p-5 space-y-3"
      >
        <p className="font-display text-xl text-[var(--color-succes)]">
          {t('postSignupSuccessTitle')}
        </p>
        <Link
          href="/compte/commandes"
          data-testid="post-signup-go-orders"
          className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
        >
          {t('postSignupSuccessCta')}
        </Link>
      </div>
    )
  }

  return (
    <section
      data-testid="post-signup-card"
      className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/60 p-5 space-y-4"
    >
      <div>
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
          {t('postSignupTitle')}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-encre-douce)]">{t('postSignupBody')}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="post-signup-name" className="block text-xs font-medium">
              Nom complet
            </label>
            <input
              id="post-signup-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="post-signup-email" className="block text-xs font-medium">
              Email (optionnel)
            </label>
            <input
              id="post-signup-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="post-signup-password" className="block text-sm font-medium">
            {t('postSignupPasswordLabel')}
          </label>
          <input
            id="post-signup-password"
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="post-signup-password"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
          />
          <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
            {t('postSignupPasswordHint', { phone: initialPhoneE164 })}
          </p>
        </div>

        {errorMsg && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          data-testid="post-signup-submit"
          className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-5 py-3 text-sm font-medium text-[var(--color-karite)] disabled:opacity-60"
        >
          {submitting ? t('postSignupSubmitting') : t('postSignupSubmit')}
        </button>
      </form>
    </section>
  )
}
