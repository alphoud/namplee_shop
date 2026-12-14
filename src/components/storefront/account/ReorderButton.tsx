'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useState } from 'react'
import { useCart } from '../CartProvider'

export function ReorderButton({
  orderId,
  orderNumber,
}: {
  readonly orderId: string
  readonly orderNumber: string
}) {
  const t = useTranslations('account')
  const router = useRouter()
  const { refreshCart } = useCart()
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleReorder() {
    setLoading(true)
    setNotice(null)
    try {
      const res = await fetch(`/api/account/orders/${encodeURIComponent(orderId)}/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = (await res.json()) as {
        error?: { message?: string }
        skippedLines?: Array<{ productName: string; formatLabel: string }>
      }
      if (!res.ok) {
        setNotice(data.error?.message ?? 'Impossible de recommander cette commande.')
        return
      }
      await refreshCart()
      if (data.skippedLines && data.skippedLines.length > 0) {
        const names = data.skippedLines
          .map((l) => `${l.productName} (${l.formatLabel})`)
          .join(', ')
        setNotice(t('reorderSkippedNotice', { items: names }))
      }
      router.push('/commande')
    } catch {
      setNotice('Amul solo — impossible de joindre le serveur.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={handleReorder}
        disabled={loading}
        data-testid={`reorder-btn-${orderNumber}`}
        className="touch-target inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2 text-sm font-medium text-[var(--color-karite)] disabled:opacity-60"
      >
        {loading ? t('reorderLoading') : t('reorderCta')}
      </button>
      {notice && (
        <p role="status" className="text-xs text-[var(--color-alerte)]">
          {notice}
        </p>
      )}
    </div>
  )
}
