'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from '../CartProvider'

export function RegisterForm() {
  const t = useTranslations('account')
  const router = useRouter()
  const { refreshCart } = useCart()

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('+221 ')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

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
          phone: phone.trim(),
          email: email.trim() || null,
          password,
        }),
      })
      const data = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setErrorMsg(data.error?.message ?? 'Impossible de créer le compte.')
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
        <label htmlFor="register-name" className="block text-sm font-medium">
          {t('registerNameLabel')}
        </label>
        <input
          id="register-name"
          type="text"
          required
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          data-testid="register-name"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
      </div>

      <div>
        <label htmlFor="register-phone" className="block text-sm font-medium">
          {t('registerPhoneLabel')}
        </label>
        <input
          id="register-phone"
          type="tel"
          required
          autoComplete="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          data-testid="register-phone"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
      </div>

      <div>
        <label htmlFor="register-email" className="block text-sm font-medium">
          {t('registerEmailLabel')}
        </label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          data-testid="register-email"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
      </div>

      <div>
        <label htmlFor="register-password" className="block text-sm font-medium">
          {t('registerPasswordLabel')}
        </label>
        <input
          id="register-password"
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          data-testid="register-password"
          className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
        />
        <p className="mt-1 text-xs text-[var(--color-encre-douce)]">{t('registerPasswordHint')}</p>
      </div>

      {errorMsg && (
        <p role="alert" className="text-sm text-[var(--color-alerte)]">
          {errorMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        data-testid="register-submit"
        className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-base font-medium text-[var(--color-karite)] disabled:opacity-60"
      >
        {submitting ? t('registerSubmitting') : t('registerSubmit')}
      </button>

      <p className="border-t border-[var(--color-pierre)] pt-4 text-center text-sm text-[var(--color-encre-douce)]">
        {t('registerAlreadyAccount')}{' '}
        <Link href="/compte/connexion" className="font-medium text-[var(--color-aubergine)] underline">
          {t('registerLoginLink')}
        </Link>
      </p>
    </form>
  )
}
