'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import React, { useEffect, useRef, useState } from 'react'
import { useCart } from '../CartProvider'
import { WolofPhrase } from '../WolofPhrase'

interface ProductCardItem {
  readonly productId: string
  readonly slug: string
  readonly name: string
  readonly tagline: string
  readonly formatLabel: string
  readonly priceFormatted: string
  readonly availability: 'in_stock' | 'low_stock' | 'out_of_stock'
  readonly defaultVariantId: string | null
}

interface ProposalItem {
  readonly proposalId: string
  readonly variantId: string
  readonly productName: string
  readonly formatLabel: string
  readonly quantity: number
  readonly unitPriceFormatted: string
  readonly lineTotalFormatted: string
}

interface ChatEntry {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly productCards?: ReadonlyArray<ProductCardItem>
  readonly proposals?: ReadonlyArray<ProposalItem>
  readonly whatsappHandoffUrl?: string | null
}

export function AssistantPanel({
  personaName,
  onClose,
}: {
  readonly personaName: string
  readonly onClose: () => void
}) {
  const t = useTranslations('assistant')
  const { setItemQuantity } = useCart()

  const [messages, setMessages] = useState<ChatEntry[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [addedProposalIds, setAddedProposalIds] = useState<Record<string, boolean>>({})
  const [sessionReady, setSessionReady] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let active = true
    async function bootstrap() {
      try {
        const res = await fetch('/api/assistant/session', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as {
          sessionId: string | null
          messages?: Array<{ id: string; role: 'user' | 'assistant'; content: string }>
        }
        if (!active) return
        if (data.sessionId && data.messages) {
          setMessages(
            data.messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
            })),
          )
          setSessionReady(true)
          return
        }
        const openRes = await fetch('/api/assistant/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ turnstileToken: 'client-turnstile-token', locale: 'fr' }),
        })
        if (active && openRes.ok) {
          setSessionReady(true)
        }
      } catch {
        // Repli silencieux : la première question rouvrira la session
      }
    }
    void bootstrap()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, loading])

  async function sendText(text: string) {
    const trimmed = text.trim()
    if (!trimmed || loading) return

    setLoading(true)
    setErrorMsg(null)
    setInput('')

    const tempUserId = `u_${Date.now()}`
    setMessages((prev) => [...prev, { id: tempUserId, role: 'user', content: trimmed }])

    try {
      const res = await fetch('/api/assistant/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          turnstileToken: sessionReady ? undefined : 'client-turnstile-token',
          locale: 'fr',
        }),
      })
      const data = (await res.json()) as {
        message?: string
        productCards?: ReadonlyArray<ProductCardItem>
        proposals?: ReadonlyArray<ProposalItem>
        whatsappHandoffUrl?: string | null
        error?: { message?: string }
      }

      if (!res.ok) {
        setErrorMsg(data.error?.message ?? 'Impossible de répondre pour le moment.')
        return
      }

      setSessionReady(true)
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: data.message ?? '',
          productCards: data.productCards,
          proposals: data.proposals,
          whatsappHandoffUrl: data.whatsappHandoffUrl,
        },
      ])
    } catch {
      setErrorMsg('Amul solo — connexion interrompue. Réessayez.')
    } finally {
      setLoading(false)
    }
  }

  async function handleAcceptProposal(proposal: ProposalItem) {
    const ok = await setItemQuantity(proposal.variantId, proposal.quantity, {
      addedVia: 'assistant',
    })
    if (ok) {
      setAddedProposalIds((prev) => ({ ...prev, [proposal.proposalId]: true }))
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={t('title', { name: personaName })}
      data-testid="assistant-panel"
      className="fixed bottom-4 right-4 z-50 flex max-h-[82vh] w-[calc(100vw-2rem)] max-w-md flex-col overflow-hidden rounded-[6px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] shadow-lg"
    >
      {/* En-tête + transparence AI Act (art. 50) */}
      <div className="border-b border-[var(--color-fil-or)] bg-[var(--color-aubergine)] px-4 py-3 text-[var(--color-karite)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg">{t('title', { name: personaName })}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeLabel')}
            data-testid="assistant-close"
            className="touch-target inline-flex items-center justify-center rounded-[4px] px-2 text-sm text-[var(--color-karite)] hover:bg-[var(--color-karite)]/15"
          >
            ✕
          </button>
        </div>
        <p
          data-testid="assistant-ai-disclosure"
          className="mt-1 text-[11px] leading-snug text-[var(--color-karite)]/85"
        >
          {t('disclosure')}
        </p>
      </div>

      {/* Fil de discussion */}
      <div
        ref={listRef}
        aria-live="polite"
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm"
      >
        <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/70 p-3 space-y-2">
          <p className="font-display text-base text-[var(--color-aubergine)]">
            <WolofPhrase>{t('welcomeWolof')}</WolofPhrase>
          </p>
          <p className="text-[var(--color-encre)]">{t('welcomeBody')}</p>
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void sendText(t('quickPrompt1'))}
                className="rounded-full border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-1 text-xs text-[var(--color-aubergine)] hover:border-[var(--color-aubergine)]"
              >
                {t('quickPrompt1')}
              </button>
              <button
                type="button"
                onClick={() => void sendText(t('quickPrompt2'))}
                className="rounded-full border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-1 text-xs text-[var(--color-aubergine)] hover:border-[var(--color-aubergine)]"
              >
                {t('quickPrompt2')}
              </button>
            </div>
          )}
        </div>

        {messages.map((entry) => (
          <div
            key={entry.id}
            data-testid={`assistant-msg-${entry.role}`}
            className={`space-y-2 ${entry.role === 'user' ? 'text-right' : 'text-left'}`}
          >
            <div
              className={`inline-block max-w-[90%] rounded-[6px] px-3.5 py-2.5 text-left ${
                entry.role === 'user'
                  ? 'bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border border-[var(--color-pierre)] bg-[var(--color-lin)]/60 text-[var(--color-encre)]'
              }`}
            >
              {entry.content}
            </div>

            {entry.proposals && entry.proposals.length > 0 && (
              <div className="space-y-2">
                {entry.proposals.map((prop) => {
                  const alreadyAdded = Boolean(addedProposalIds[prop.proposalId])
                  return (
                    <div
                      key={prop.proposalId}
                      data-testid="assistant-proposal-card"
                      className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-3 space-y-2"
                    >
                      <p className="font-medium text-[var(--color-encre)]">
                        {prop.productName} · {prop.formatLabel}
                      </p>
                      <p className="text-xs text-[var(--color-encre-douce)]">
                        {prop.quantity} × {prop.unitPriceFormatted} ={' '}
                        <strong className="text-[var(--color-aubergine)]">
                          {prop.lineTotalFormatted}
                        </strong>
                      </p>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => void handleAcceptProposal(prop)}
                        data-testid="assistant-proposal-accept"
                        className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2 text-xs font-medium text-[var(--color-karite)] disabled:bg-[var(--color-succes)]"
                      >
                        {alreadyAdded
                          ? t('proposalAdded')
                          : t('proposalAddCta', { qty: prop.quantity })}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {entry.productCards && entry.productCards.length > 0 && (
              <div className="space-y-2">
                {entry.productCards.map((card) => (
                  <div
                    key={card.productId}
                    className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-3"
                  >
                    <div>
                      <p className="font-medium text-[var(--color-encre)]">{card.name}</p>
                      <p className="text-xs text-[var(--color-encre-douce)]">
                        {card.formatLabel} · {card.priceFormatted}
                      </p>
                    </div>
                    <Link
                      href={`/produits/${card.slug}`}
                      className="rounded-[4px] border border-[var(--color-aubergine)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-aubergine)]"
                    >
                      {t('viewProduct')}
                    </Link>
                  </div>
                ))}
              </div>
            )}

            {entry.whatsappHandoffUrl && (
              <div>
                <a
                  href={entry.whatsappHandoffUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] px-3 py-1.5 text-xs font-medium text-[var(--color-aubergine)]"
                >
                  {t('whatsappCta')}
                </a>
              </div>
            )}
          </div>
        ))}

        {loading && (
          <p className="text-xs italic text-[var(--color-encre-douce)]">
            {t('writing', { name: personaName })}
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="text-xs text-[var(--color-alerte)]">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Formulaire de saisie */}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void sendText(input)
        }}
        className="flex items-center gap-2 border-t border-[var(--color-pierre)] bg-[var(--color-lin)]/50 p-3"
      >
        <input
          type="text"
          maxLength={500}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('inputPlaceholder')}
          data-testid="assistant-input"
          className="flex-1 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={loading || input.trim().length === 0}
          data-testid="assistant-send"
          className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2 text-sm font-medium text-[var(--color-karite)] disabled:opacity-50"
        >
          {t('send')}
        </button>
      </form>
    </div>
  )
}
