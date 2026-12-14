'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from '../CartProvider'

export function AccountSettingsClient({
  initialEmailOptIn,
  initialWhatsappOptIn,
}: {
  readonly initialEmailOptIn: boolean
  readonly initialWhatsappOptIn: boolean
}) {
  const t = useTranslations('account')
  const router = useRouter()
  const { refreshCart } = useCart()

  const [emailOptIn, setEmailOptIn] = useState(initialEmailOptIn)
  const [whatsappOptIn, setWhatsappOptIn] = useState(initialWhatsappOptIn)
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [prefsMessage, setPrefsMessage] = useState<string | null>(null)

  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  async function handleSavePrefs(e: React.FormEvent) {
    e.preventDefault()
    setSavingPrefs(true)
    setPrefsMessage(null)
    try {
      const res = await fetch('/api/account/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          marketingEmailOptIn: emailOptIn,
          marketingWhatsappOptIn: whatsappOptIn,
        }),
      })
      if (res.ok) {
        setPrefsMessage(t('settingsSavedPrefs'))
      }
    } finally {
      setSavingPrefs(false)
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault()
    setDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch('/api/account/privacy/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: deletePassword,
          confirmation: deleteConfirm,
        }),
      })
      const data = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setDeleteError(data.error?.message ?? 'Impossible de supprimer le compte.')
        return
      }
      await refreshCart()
      router.push('/')
      router.refresh()
    } catch {
      setDeleteError('Amul solo — impossible de joindre le serveur.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-8 max-w-2xl">
      {/* Préférences de communication */}
      <form
        onSubmit={handleSavePrefs}
        className="space-y-4 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-6"
      >
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
          {t('settingsPrefsTitle')}
        </h2>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={emailOptIn}
            onChange={(e) => setEmailOptIn(e.target.checked)}
            data-testid="settings-email-optin"
            className="h-4 w-4 accent-[var(--color-aubergine)]"
          />
          <span>{t('settingsEmailOptIn')}</span>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={whatsappOptIn}
            onChange={(e) => setWhatsappOptIn(e.target.checked)}
            data-testid="settings-whatsapp-optin"
            className="h-4 w-4 accent-[var(--color-aubergine)]"
          />
          <span>{t('settingsWhatsappOptIn')}</span>
        </label>
        {prefsMessage && (
          <p role="status" className="text-sm text-[var(--color-succes)]">
            {prefsMessage}
          </p>
        )}
        <button
          type="submit"
          disabled={savingPrefs}
          data-testid="settings-save-prefs"
          className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)] disabled:opacity-60"
        >
          {savingPrefs ? t('settingsSavingPrefs') : t('settingsSavePrefs')}
        </button>
      </form>

      {/* Export JSON CDP / RGPD */}
      <section className="space-y-3 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-6">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
          {t('settingsExportTitle')}
        </h2>
        <p className="text-sm text-[var(--color-encre-douce)]">{t('settingsExportBody')}</p>
        <a
          href="/api/account/privacy/export"
          download
          data-testid="settings-export-json"
          className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] px-5 py-2.5 text-sm font-medium text-[var(--color-aubergine)]"
        >
          {t('settingsExportCta')}
        </a>
      </section>

      {/* Suppression / anonymisation vérifiée par mot de passe */}
      <form
        onSubmit={handleDeleteAccount}
        className="space-y-4 rounded-[6px] border border-[var(--color-alerte)]/60 bg-[var(--color-karite)] p-6"
      >
        <h2 className="font-display text-2xl text-[var(--color-alerte)]">
          {t('settingsDeleteTitle')}
        </h2>
        <p className="text-sm text-[var(--color-encre-douce)]">{t('settingsDeleteBody')}</p>

        <div>
          <label htmlFor="delete-password" className="block text-sm font-medium">
            {t('settingsDeletePasswordLabel')}
          </label>
          <input
            id="delete-password"
            type="password"
            required
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            data-testid="settings-delete-password"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="delete-confirm" className="block text-sm font-medium">
            {t('settingsDeleteConfirmLabel')}
          </label>
          <input
            id="delete-confirm"
            type="text"
            required
            placeholder="SUPPRIMER"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            data-testid="settings-delete-confirm"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2 text-base"
          />
        </div>

        {deleteError && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {deleteError}
          </p>
        )}

        <button
          type="submit"
          disabled={deleting}
          data-testid="settings-delete-submit"
          className="touch-target rounded-[4px] bg-[var(--color-alerte)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)] disabled:opacity-60"
        >
          {deleting ? t('settingsDeleting') : t('settingsDeleteCta')}
        </button>
      </form>
    </div>
  )
}
