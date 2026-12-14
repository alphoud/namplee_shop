'use client'

import React, { useCallback, useEffect, useState } from 'react'

interface ReviewModerationItem {
  readonly id: string
  readonly productId: string
  readonly orderId: string
  readonly authorDisplayName: string
  readonly rating: number
  readonly title: string | null
  readonly comment: string
  readonly status: 'pending' | 'published' | 'rejected'
  readonly createdAt: string
}

export default function AtelierAvisPage() {
  const [reviews, setReviews] = useState<ReviewModerationItem[]>([])
  const [filter, setFilter] = useState<'pending' | 'published' | 'rejected' | 'all'>('pending')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (status: string) => {
    setLoading(true)
    setError(null)
    try {
      const qs = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`
      const res = await fetch(`/api/admin/reviews${qs}`, { cache: 'no-store' })
      const json = (await res.json()) as {
        reviews?: ReviewModerationItem[]
        error?: { message?: string }
      }
      if (!res.ok) {
        setError(json.error?.message ?? 'Accès refusé.')
      } else {
        setReviews(json.reviews ?? [])
      }
    } catch {
      setError('Impossible de charger les avis.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(filter)
  }, [load, filter])

  async function moderate(reviewId: string, status: 'published' | 'rejected') {
    const res = await fetch('/api/admin/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewId, status }),
    })
    if (!res.ok) {
      const json = (await res.json()) as { error?: { message?: string } }
      setError(json.error?.message ?? 'Modération impossible.')
      return
    }
    await load(filter)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-fil-or)] pb-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[var(--color-encre-douce)]">
            Loi 2021-25 · Achats livrés vérifiés uniquement
          </p>
          <h1 className="font-display text-3xl text-[var(--color-aubergine)]">
            Modération des avis clientes
          </h1>
        </div>

        <div className="flex gap-2">
          {(['pending', 'published', 'rejected', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`touch-target rounded-[4px] border px-3 py-1.5 text-xs font-medium ${
                filter === st
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-white text-[var(--color-encre)]'
              }`}
            >
              {st === 'pending'
                ? 'En attente'
                : st === 'published'
                  ? 'Publiés'
                  : st === 'rejected'
                    ? 'Refusés'
                    : 'Tous'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-[6px] border border-[var(--color-alerte)] bg-[var(--color-alerte)]/10 p-3 text-sm text-[var(--color-alerte)]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[var(--color-encre-douce)]">Chargement…</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-[var(--color-encre-douce)]">Aucun avis dans cette vue.</p>
      ) : (
        <ul className="space-y-4">
          {reviews.map((r) => (
            <li
              key={r.id}
              className="rounded-[6px] border border-[var(--color-pierre)] bg-white p-4 space-y-2 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[var(--color-aubergine)]">
                  {r.authorDisplayName} · {r.rating}/5 ·{' '}
                  <span className="text-xs uppercase text-[var(--color-succes)]">Achat vérifié</span>
                </p>
                <span className="text-xs text-[var(--color-encre-douce)]">{r.status}</span>
              </div>
              {r.title && <p className="font-medium">{r.title}</p>}
              <p className="text-[var(--color-encre-douce)]">{r.comment}</p>
              <div className="flex gap-2 pt-2">
                {r.status !== 'published' && (
                  <button
                    type="button"
                    onClick={() => void moderate(r.id, 'published')}
                    className="touch-target rounded-[4px] bg-[var(--color-succes)] px-3.5 py-1.5 text-xs font-medium text-white"
                  >
                    Publier
                  </button>
                )}
                {r.status !== 'rejected' && (
                  <button
                    type="button"
                    onClick={() => void moderate(r.id, 'rejected')}
                    className="touch-target rounded-[4px] border border-[var(--color-alerte)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-alerte)]"
                  >
                    Refuser
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
