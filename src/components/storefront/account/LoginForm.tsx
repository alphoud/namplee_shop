'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from '../CartProvider'

export function LoginForm() {
  const t = useTranslations('account')
  const router = useRouter()
  const { refreshCart } = useCart()

  const [phone, setPhone] = useState('+221 ')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const res = await fetch('/api/account/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: phone.trim(),
          password,
        }),
      })
      const data = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setErrorMsg(data.error?.message ?? 'Identifiants incorrects.')
        return
      }
      await refreshCart()
      router.push('/compte')
      router.refresh()
    } catch {
      setErrorMsg('Amul solo — impossible de joindre le serveur.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-6"
    >
      <div>
        <label htmlFor="login-phone" className="block text-sm font-medium">
          {t('loginPhoneLabel')}
        </label>
        <input
          id="login-phone"
          type="tel"
          required
          autoComplete="tel"
          placeholder={t('loginPhonePlaceholder')}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          data-testid="login-phone"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
      </div>

      <div>
        <label htmlFor="login-password" className="block text-sm font-medium">
          {t('loginPasswordLabel')}
        </label>
        <input
          id="login-password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          data-testid="login-password"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
      </div>

      {errorMsg && (
        <p role="alert" className="text-sm text-[var(--color-alerte)]">
          {errorMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        data-testid="login-submit"
        className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)] disabled:opacity-60"
      >
        {submitting ? t('loginSubmitting') : t('loginSubmit')}
      </button>

      <p className="border-t border-[var(--color-pierre)] pt-4 text-center text-sm text-[var(--color-encre-douce)]">
        {t('loginNoAccount')}{' '}
        <Link href="/compte/inscription" className="font-medium text-[var(--color-aubergine)] underline">
          {t('loginCreateLink')}
        </Link>
      </p>
    </form>
  )
}
