'use client'

import { useTranslations } from 'next-intl'
import React, { useState } from 'react'

export interface RecipientZoneOption {
  readonly id: string
  readonly name: string
  readonly communes: ReadonlyArray<string>
}

export interface ClientSavedRecipient {
  readonly id: string
  readonly label: string
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly zoneId: string
  readonly commune: string
  readonly neighborhood: string
  readonly landmark: string
  readonly addressLine: string | null
  readonly instructions: string | null
  readonly isDefault: boolean
}

export function SavedRecipientsManager({
  initialRecipients,
  zones,
}: {
  readonly initialRecipients: ReadonlyArray<ClientSavedRecipient>
  readonly zones: ReadonlyArray<RecipientZoneOption>
}) {
  const t = useTranslations('account')
  const defaultZone = zones[0]

  const [recipients, setRecipients] = useState<ClientSavedRecipient[]>([...initialRecipients])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('+221 ')
  const [zoneId, setZoneId] = useState(defaultZone?.id ?? '')
  const [commune, setCommune] = useState(defaultZone?.communes[0] ?? '')
  const [neighborhood, setNeighborhood] = useState('')
  const [landmark, setLandmark] = useState('')
  const [addressLine, setAddressLine] = useState('')
  const [instructions, setInstructions] = useState('')
  const [isDefault, setIsDefault] = useState(initialRecipients.length === 0)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const selectedZone = zones.find((z) => z.id === zoneId) ?? defaultZone

  function resetForm() {
    setEditingId(null)
    setLabel('')
    setRecipientName('')
    setRecipientPhone('+221 ')
    setZoneId(defaultZone?.id ?? '')
    setCommune(defaultZone?.communes[0] ?? '')
    setNeighborhood('')
    setLandmark('')
    setAddressLine('')
    setInstructions('')
    setIsDefault(false)
    setErrorMsg(null)
  }

  function startEdit(r: ClientSavedRecipient) {
    setEditingId(r.id)
    setLabel(r.label)
    setRecipientName(r.recipientName)
    setRecipientPhone(r.recipientPhoneE164)
    setZoneId(r.zoneId)
    setCommune(r.commune)
    setNeighborhood(r.neighborhood)
    setLandmark(r.landmark)
    setAddressLine(r.addressLine ?? '')
    setInstructions(r.instructions ?? '')
    setIsDefault(r.isDefault)
    setErrorMsg(null)
  }

  async function reloadList() {
    const res = await fetch('/api/account/recipients', { cache: 'no-store' })
    if (res.ok) {
      const data = (await res.json()) as { recipients: ClientSavedRecipient[] }
      setRecipients(data.recipients)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setErrorMsg(null)
    try {
      const url = editingId
        ? `/api/account/recipients/${encodeURIComponent(editingId)}`
        : '/api/account/recipients'
      const method = editingId ? 'PATCH' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: label.trim(),
          recipientName: recipientName.trim(),
          recipientPhone: recipientPhone.trim(),
          zoneId,
          commune,
          neighborhood: neighborhood.trim(),
          landmark: landmark.trim(),
          addressLine: addressLine.trim() || null,
          instructions: instructions.trim() || null,
          isDefault,
        }),
      })
      const data = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setErrorMsg(data.error?.message ?? "Impossible d'enregistrer ce proche.")
        return
      }
      await reloadList()
      resetForm()
    } catch {
      setErrorMsg('Amul solo — impossible de joindre le serveur.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    setErrorMsg(null)
    const res = await fetch(`/api/account/recipients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      await reloadList()
      if (editingId === id) resetForm()
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
      {/* Liste des proches */}
      <div className="space-y-4">
        {recipients.length === 0 ? (
          <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-6 text-sm text-[var(--color-encre-douce)]">
            {t('recipientsEmpty')}
          </div>
        ) : (
          recipients.map((r) => (
            <article
              key={r.id}
              data-testid={`saved-recipient-card-${r.id}`}
              className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-xl text-[var(--color-aubergine)]">{r.label}</h3>
                  {r.isDefault && (
                    <span className="badge-parallelogram bg-[var(--color-aubergine)] px-2.5 py-0.5 text-xs text-[var(--color-karite)]">
                      <span>{t('recipientsDefaultBadge')}</span>
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(r)}
                    className="rounded-[4px] border border-[var(--color-pierre)] px-3 py-1 text-xs font-medium text-[var(--color-encre)] hover:border-[var(--color-aubergine)]"
                  >
                    {t('recipientsEditAction')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(r.id)}
                    data-testid={`delete-recipient-${r.id}`}
                    className="rounded-[4px] border border-[var(--color-pierre)] px-3 py-1 text-xs font-medium text-[var(--color-alerte)] hover:border-[var(--color-alerte)]"
                  >
                    {t('recipientsDeleteAction')}
                  </button>
                </div>
              </div>
              <p className="text-sm font-medium text-[var(--color-encre)]">
                {r.recipientName} · {r.recipientPhoneE164}
              </p>
              <p className="text-sm text-[var(--color-encre-douce)]">
                {r.commune} — {r.neighborhood} ({r.landmark})
              </p>
              {r.instructions && (
                <p className="text-xs text-[var(--color-encre-douce)]">{r.instructions}</p>
              )}
            </article>
          ))
        )}
      </div>

      {/* Formulaire ajout / édition */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)]/50 p-6"
      >
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
          {editingId ? t('recipientsEditTitle') : t('recipientsAddTitle')}
        </h2>

        <div>
          <label htmlFor="recipient-label" className="block text-sm font-medium">
            {t('recipientsLabelField')}
          </label>
          <input
            id="recipient-label"
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            data-testid="recipient-label"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="recipient-name-input" className="block text-sm font-medium">
            {t('recipientsNameField')}
          </label>
          <input
            id="recipient-name-input"
            type="text"
            required
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            data-testid="recipient-name"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="recipient-phone-input" className="block text-sm font-medium">
            {t('recipientsPhoneField')}
          </label>
          <input
            id="recipient-phone-input"
            type="tel"
            required
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
            data-testid="recipient-phone"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="recipient-zone" className="block text-sm font-medium">
              {t('recipientsZoneField')}
            </label>
            <select
              id="recipient-zone"
              value={zoneId}
              onChange={(e) => {
                const nextId = e.target.value
                setZoneId(nextId)
                const found = zones.find((z) => z.id === nextId)
                setCommune(found?.communes[0] ?? '')
              }}
              data-testid="recipient-zone"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="recipient-commune" className="block text-sm font-medium">
              {t('recipientsCommuneField')}
            </label>
            <select
              id="recipient-commune"
              value={commune}
              onChange={(e) => setCommune(e.target.value)}
              data-testid="recipient-commune"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
            >
              {(selectedZone?.communes ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="recipient-neighborhood" className="block text-sm font-medium">
            {t('recipientsNeighborhoodField')}
          </label>
          <input
            id="recipient-neighborhood"
            type="text"
            required
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
            data-testid="recipient-neighborhood"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="recipient-landmark" className="block text-sm font-medium">
            {t('recipientsLandmarkField')}
          </label>
          <input
            id="recipient-landmark"
            type="text"
            required
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
            data-testid="recipient-landmark"
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="recipient-address" className="block text-sm font-medium">
            {t('recipientsAddressLineField')}
          </label>
          <input
            id="recipient-address"
            type="text"
            value={addressLine}
            onChange={(e) => setAddressLine(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <div>
          <label htmlFor="recipient-instructions" className="block text-sm font-medium">
            {t('recipientsInstructionsField')}
          </label>
          <textarea
            id="recipient-instructions"
            rows={2}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-base"
          />
        </div>

        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-aubergine)]"
          />
          <span>{t('recipientsDefaultField')}</span>
        </label>

        {errorMsg && (
          <p role="alert" className="text-sm text-[var(--color-alerte)]">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            data-testid="recipient-submit"
            className="touch-target flex-1 rounded-[4px] bg-[var(--color-aubergine)] px-5 py-3 text-sm font-medium text-[var(--color-karite)] disabled:opacity-60"
          >
            {saving ? t('recipientsSaving') : t('recipientsSave')}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="touch-target rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-4 py-3 text-sm"
            >
              {t('recipientsCancelEdit')}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
