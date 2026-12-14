'use client'

import React, { useState } from 'react'

export function VerifiedReviewForm({
  orderId,
  items,
}: {
  readonly orderId: string
  readonly items: ReadonlyArray<{ readonly productId: string; readonly productName: string }>
}) {
  const [productId, setProductId] = useState(items[0]?.productId ?? '')
  const [rating, setRating] = useState(5)
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (items.length === 0) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          productId,
          rating,
          title: title.trim() || null,
          comment,
        }),
      })
      const json = (await res.json()) as { error?: { message?: string } }
      if (!res.ok) {
        setError(json.error?.message ?? "Impossible d'enregistrer votre avis.")
      } else {
        setDone(true)
      }
    } catch {
      setError('Connexion interrompue.')
    } finally {
      setSubmitting(false)
    }
  }

  if (done) {
    return (
      <p className="rounded-[4px] border border-[var(--color-succes)] bg-[var(--color-succes)]/10 p-3 text-sm text-[var(--color-succes)]">
        Jërëjëf ! Votre avis vérifié a été enregistré et sera publié après validation par l&apos;atelier.
      </p>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)]/40 p-5 text-sm"
    >
      <h2 className="font-display text-xl text-[var(--color-aubergine)]">
        Partager votre avis vérifié
      </h2>
      {items.length > 1 && (
        <select
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
        >
          {items.map((it) => (
            <option key={it.productId} value={it.productId}>
              {it.productName}
            </option>
          ))}
        </select>
      )}
      <div className="flex items-center gap-3">
        <label htmlFor="review-rating" className="text-xs font-medium text-[var(--color-encre-douce)]">
          Note :
        </label>
        <select
          id="review-rating"
          value={rating}
          onChange={(e) => setRating(Number(e.target.value))}
          className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-1.5"
        >
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} / 5
            </option>
          ))}
        </select>
      </div>
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Titre (optionnel)"
        maxLength={120}
        className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
      />
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        required
        minLength={10}
        maxLength={800}
        rows={3}
        placeholder="Votre ressenti sur la texture, le parfum ou l'hydratation…"
        className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2"
      />
      {error && <p className="text-xs text-[var(--color-alerte)]">{error}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2 text-xs font-medium text-[var(--color-karite)] disabled:opacity-50"
      >
        {submitting ? 'Envoi…' : 'Envoyer mon avis vérifié'}
      </button>
    </form>
  )
}
