'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useEffect, useState } from 'react'
import { useCart } from './CartProvider'

export interface CheckoutZoneOption {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly communes: ReadonlyArray<string>
  readonly feeFormatted: string
  readonly freeThresholdFormatted: string | null
  readonly etaLabel: string | null
}

export interface CheckoutInitialBuyer {
  readonly name: string
  readonly phoneE164: string
  readonly email: string | null
}

export interface CheckoutSavedRecipientOption {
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

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return '01950000-0000-7000-8000-000000000000'
}

export function CheckoutForm({
  zones,
  initialIsGift = false,
  initialBuyer = null,
  savedRecipients = [],
}: {
  readonly zones: ReadonlyArray<CheckoutZoneOption>
  readonly initialIsGift?: boolean
  readonly initialBuyer?: CheckoutInitialBuyer | null
  readonly savedRecipients?: ReadonlyArray<CheckoutSavedRecipientOption>
}) {
  const t = useTranslations('checkout')
  const tCart = useTranslations('cart')
  const router = useRouter()
  const { cart, refreshCart } = useCart()

  const defaultZone = zones[0]
  const [isForSomeoneElse, setIsForSomeoneElse] = useState(initialIsGift)
  const [buyerName, setBuyerName] = useState(initialBuyer?.name ?? '')
  const [buyerPhone, setBuyerPhone] = useState(
    initialBuyer?.phoneE164 ?? (initialIsGift ? '+33 ' : '+221 '),
  )
  const [buyerWhatsapp, setBuyerWhatsapp] = useState(true)
  const [buyerEmail, setBuyerEmail] = useState(initialBuyer?.email ?? '')
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(null)

  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('+221 ')
  const [recipientAltPhone, setRecipientAltPhone] = useState('')
  const [deliveryZoneId, setDeliveryZoneId] = useState(defaultZone?.id ?? '')
  const [deliveryCommune, setDeliveryCommune] = useState(defaultZone?.communes[0] ?? '')
  const [deliveryNeighborhood, setDeliveryNeighborhood] = useState('')
  const [deliveryLandmark, setDeliveryLandmark] = useState('')
  const [deliveryAddressLine, setDeliveryAddressLine] = useState('')
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null)
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null)
  const [preferredDeliverySlot, setPreferredDeliverySlot] = useState<
    'anytime' | 'morning' | 'afternoon' | 'evening'
  >('anytime')
  const [deliveryInstructions, setDeliveryInstructions] = useState('')

  const [giftMessage, setGiftMessage] = useState('')
  const [hidePricesOnSlip, setHidePricesOnSlip] = useState(true)
  const [isSurprise, setIsSurprise] = useState(false)

  // Paiement : choix adapté selon Pour moi / Pour un proche (§9.1.4)
  const [paymentChoice, setPaymentChoice] = useState<
    'self_cod' | 'self_prepay' | 'gift_recipient_cod' | 'gift_buyer_prepay'
  >(initialIsGift ? 'gift_buyer_prepay' : 'self_cod')

  const [termsAccepted, setTermsAccepted] = useState(false)
  const [marketingWhatsappOptIn, setMarketingWhatsappOptIn] = useState(false)
  const [marketingEmailOptIn, setMarketingEmailOptIn] = useState(false)

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateClientUuid())
  const [promoInput, setPromoInput] = useState('')
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null)
  const [promoApplying, setPromoApplying] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [priceChangedNotice, setPriceChangedNotice] = useState(false)
  const [quoteReadyForZone, setQuoteReadyForZone] = useState(false)

  const selectedZone = zones.find((z) => z.id === deliveryZoneId) ?? defaultZone

  useEffect(() => {
    if (!deliveryZoneId) return
    let active = true
    setQuoteReadyForZone(false)
    void refreshCart(deliveryZoneId, appliedPromoCode).then(() => {
      if (active) setQuoteReadyForZone(true)
    })
    return () => {
      active = false
    }
  }, [deliveryZoneId, appliedPromoCode, refreshCart])

  async function handleApplyPromo() {
    const code = promoInput.trim().toUpperCase()
    if (!code) return
    setPromoApplying(true)
    setPromoError(null)
    const res = await refreshCart(deliveryZoneId, code)
    setPromoApplying(false)
    if (!res.ok) {
      setPromoError(res.errorMessage ?? 'Code avantage invalide.')
      setAppliedPromoCode(null)
      await refreshCart(deliveryZoneId, null)
    } else {
      setAppliedPromoCode(code)
      setIdempotencyKey(generateClientUuid())
    }
  }

  async function handleRemovePromo() {
    setPromoInput('')
    setPromoError(null)
    setAppliedPromoCode(null)
    setIdempotencyKey(generateClientUuid())
    await refreshCart(deliveryZoneId, null)
  }

  function handleZoneChange(newZoneId: string) {
    setDeliveryZoneId(newZoneId)
    const found = zones.find((z) => z.id === newZoneId)
    setDeliveryCommune(found?.communes[0] ?? '')
    setIdempotencyKey(generateClientUuid())
  }

  function handleToggleGift(nextIsGift: boolean) {
    setIsForSomeoneElse(nextIsGift)
    setPaymentChoice(nextIsGift ? 'gift_buyer_prepay' : 'self_cod')
    setIdempotencyKey(generateClientUuid())
  }

  function handleApplySavedRecipient(recipient: CheckoutSavedRecipientOption) {
    setSelectedRecipientId(recipient.id)
    setIsForSomeoneElse(true)
    if (paymentChoice === 'self_cod' || paymentChoice === 'self_prepay') {
      setPaymentChoice('gift_buyer_prepay')
    }
    setRecipientName(recipient.recipientName)
    setRecipientPhone(recipient.recipientPhoneE164)
    const matchedZone = zones.find((z) => z.id === recipient.zoneId) ?? defaultZone
    if (matchedZone) {
      setDeliveryZoneId(matchedZone.id)
      setDeliveryCommune(
        matchedZone.communes.includes(recipient.commune)
          ? recipient.commune
          : (matchedZone.communes[0] ?? ''),
      )
    }
    setDeliveryNeighborhood(recipient.neighborhood)
    setDeliveryLandmark(recipient.landmark)
    setDeliveryAddressLine(recipient.addressLine ?? '')
    setDeliveryInstructions(recipient.instructions ?? '')
    setIdempotencyKey(generateClientUuid())
  }

  function handleShareLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDeliveryLat(Number(pos.coords.latitude.toFixed(6)))
        setDeliveryLng(Number(pos.coords.longitude.toFixed(6)))
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 8000 },
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (cart.lines.length === 0 || !cart.quoteHash) {
      setErrorMsg('Votre panier est vide.')
      return
    }
    setSubmitting(true)
    setErrorMsg(null)
    setPriceChangedNotice(false)

    const payer: 'buyer' | 'recipient' =
      isForSomeoneElse && paymentChoice === 'gift_recipient_cod' ? 'recipient' : 'buyer'
    const paymentTiming: 'on_delivery' | 'before_dispatch' =
      paymentChoice === 'self_prepay' || paymentChoice === 'gift_buyer_prepay'
        ? 'before_dispatch'
        : 'on_delivery'
    const paymentMethod: 'cash_on_delivery' | 'mobile_money_manual' =
      paymentTiming === 'before_dispatch' ? 'mobile_money_manual' : 'cash_on_delivery'

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
          buyerName: buyerName.trim(),
          buyerPhone: buyerPhone.trim(),
          buyerEmail: buyerEmail.trim() || null,
          buyerWhatsapp,
          isForSomeoneElse,
          isSurprise: isForSomeoneElse ? isSurprise : false,
          recipientName: isForSomeoneElse ? recipientName.trim() : null,
          recipientPhone: isForSomeoneElse ? recipientPhone.trim() : null,
          recipientAltPhone: recipientAltPhone.trim() || null,
          deliveryZoneId,
          deliveryCommune,
          deliveryNeighborhood: deliveryNeighborhood.trim(),
          deliveryLandmark: deliveryLandmark.trim(),
          deliveryAddressLine: deliveryAddressLine.trim() || null,
          deliveryLat,
          deliveryLng,
          deliveryInstructions: deliveryInstructions.trim() || null,
          preferredDeliverySlot,
          giftMessage: isForSomeoneElse && giftMessage.trim() ? giftMessage.trim() : null,
          hidePricesOnSlip: isForSomeoneElse ? hidePricesOnSlip : false,
          payer,
          paymentMethod,
          paymentTiming,
          expectedTotalXof: cart.totalXof,
          expectedQuoteHash: cart.quoteHash,
          promoCode: appliedPromoCode ?? undefined,
          termsAccepted,
          marketingEmailOptIn,
          marketingWhatsappOptIn,
          idempotencyKey,
          turnstileToken: 'client-turnstile-token',
        }),
      })

      const json = (await res.json()) as {
        orderNumber?: string
        error?: { code?: string; message?: string }
      }

      if (!res.ok) {
        if (json.error?.code === 'PRICE_CHANGED') {
          setPriceChangedNotice(true)
          setIdempotencyKey(generateClientUuid())
          await refreshCart(deliveryZoneId)
        } else {
          setErrorMsg(json.error?.message ?? 'Impossible de valider la commande.')
        }
        return
      }

      await refreshCart()
      router.push(`/commande/merci/${encodeURIComponent(json.orderNumber!)}`)
    } catch {
      setErrorMsg('Connexion interrompue. Veuillez réessayer.')
    } finally {
      setSubmitting(false)
    }
  }

  if (cart.lines.length === 0) {
    return (
      <div className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-lin)] p-8 text-center">
        <p className="font-display text-2xl text-[var(--color-aubergine)]">{tCart('emptyTitle')}</p>
        <p className="mt-2 text-sm text-[var(--color-encre-douce)]">{tCart('emptyBody')}</p>
        <Link
          href="/boutique"
          className="touch-target mt-6 inline-flex items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-3 text-sm font-medium text-[var(--color-karite)]"
        >
          {tCart('emptyCta')}
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-8 lg:grid-cols-12" noValidate={false}>
      <div className="space-y-8 lg:col-span-7">
        {/* 1. Pour qui ? */}
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-4">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('forWhoTitle')}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              data-testid="checkout-toggle-self"
              onClick={() => handleToggleGift(false)}
              className={`touch-target rounded-[4px] border px-4 py-3 text-left text-sm font-medium ${
                !isForSomeoneElse
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-[var(--color-lin)] text-[var(--color-encre)]'
              }`}
            >
              {t('forSelf')}
            </button>
            <button
              type="button"
              data-testid="checkout-toggle-gift"
              onClick={() => handleToggleGift(true)}
              className={`touch-target rounded-[4px] border px-4 py-3 text-left text-sm font-medium ${
                isForSomeoneElse
                  ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                  : 'border-[var(--color-pierre)] bg-[var(--color-lin)] text-[var(--color-encre)]'
              }`}
            >
              {t('forSomeoneElse')}
            </button>
          </div>
        </section>

        {/* 2. Vos coordonnées (acheteur) */}
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl text-[var(--color-aubergine)]">{t('buyerTitle')}</h2>
            {initialBuyer && (
              <span className="text-xs text-[var(--color-succes)]">
                {t('accountConnectedAs', {
                  name: initialBuyer.name,
                  phone: initialBuyer.phoneE164,
                })}
              </span>
            )}
          </div>
          <div className="space-y-3">
            <div>
              <label htmlFor="buyer-name" className="block text-sm font-medium">
                {t('buyerName')}
              </label>
              <input
                id="buyer-name"
                type="text"
                required
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                data-testid="checkout-buyer-name"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              />
            </div>

            <div>
              <label htmlFor="buyer-phone" className="block text-sm font-medium">
                {t('buyerPhone')}
              </label>
              <input
                id="buyer-phone"
                type="tel"
                required
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                data-testid="checkout-buyer-phone"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              />
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">{t('buyerPhoneHint')}</p>
            </div>

            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={buyerWhatsapp}
                onChange={(e) => setBuyerWhatsapp(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-aubergine)]"
              />
              <span>{t('buyerWhatsapp')}</span>
            </label>

            <div>
              <label htmlFor="buyer-email" className="block text-sm font-medium">
                {t('buyerEmail')}
              </label>
              <input
                id="buyer-email"
                type="email"
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                data-testid="checkout-buyer-email"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              />
              <p className="mt-1 text-xs text-[var(--color-encre-douce)]">
                {isForSomeoneElse ? t('buyerEmailHintGift') : t('buyerEmailHintSelf')}
              </p>
            </div>
          </div>
        </section>

        {/* 3. Livraison (Dakar -> Thiès) */}
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-4">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('deliveryTitle')}
          </h2>

          {savedRecipients.length > 0 && (
            <div
              data-testid="checkout-saved-recipients"
              className="rounded-[4px] border border-[var(--color-fil-or)] bg-[var(--color-lin)]/70 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-[var(--color-aubergine)]">
                  {t('savedRecipientsTitle')}
                </p>
                <Link
                  href="/compte/proches"
                  className="text-xs text-[var(--color-aubergine)] underline"
                >
                  {t('savedRecipientsManageLink')}
                </Link>
              </div>
              <p className="text-xs text-[var(--color-encre-douce)]">{t('savedRecipientsHint')}</p>
              <div className="flex flex-wrap gap-2">
                {savedRecipients.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleApplySavedRecipient(r)}
                    data-testid={`saved-recipient-pick-${r.id}`}
                    className={`touch-target rounded-full border px-3.5 py-2 text-xs font-medium transition-colors ${
                      selectedRecipientId === r.id
                        ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                        : 'border-[var(--color-pierre)] bg-[var(--color-karite)] text-[var(--color-encre)] hover:border-[var(--color-aubergine)]'
                    }`}
                  >
                    {r.label} · {r.commune}
                  </button>
                ))}
              </div>
            </div>
          )}

          {isForSomeoneElse && (
            <div className="space-y-3 rounded-[4px] border border-[var(--color-fil-or)] bg-[var(--color-lin)]/60 p-4">
              <div>
                <label htmlFor="recipient-name" className="block text-sm font-medium">
                  {t('recipientName')}
                </label>
                <input
                  id="recipient-name"
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  data-testid="checkout-recipient-name"
                  className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
                />
              </div>

              <div>
                <label htmlFor="recipient-phone" className="block text-sm font-medium">
                  {t('recipientPhone')}
                </label>
                <input
                  id="recipient-phone"
                  type="tel"
                  required
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  data-testid="checkout-recipient-phone"
                  className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
                />
              </div>

              <div>
                <label htmlFor="recipient-alt-phone" className="block text-sm font-medium">
                  {t('recipientAltPhone')}
                </label>
                <input
                  id="recipient-alt-phone"
                  type="tel"
                  value={recipientAltPhone}
                  onChange={(e) => setRecipientAltPhone(e.target.value)}
                  className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3.5 py-2.5 text-base"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="delivery-zone" className="block text-sm font-medium">
                {t('zone')}
              </label>
              <select
                id="delivery-zone"
                required
                value={deliveryZoneId}
                onChange={(e) => handleZoneChange(e.target.value)}
                data-testid="checkout-zone"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} ({z.feeFormatted}
                    {z.etaLabel ? ` · ${z.etaLabel}` : ''})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="delivery-commune" className="block text-sm font-medium">
                {t('commune')}
              </label>
              <select
                id="delivery-commune"
                required
                value={deliveryCommune}
                onChange={(e) => setDeliveryCommune(e.target.value)}
                data-testid="checkout-commune"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              >
                {(selectedZone?.communes ?? []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="delivery-neighborhood" className="block text-sm font-medium">
                {t('neighborhood')}
              </label>
              <input
                id="delivery-neighborhood"
                type="text"
                required
                value={deliveryNeighborhood}
                onChange={(e) => setDeliveryNeighborhood(e.target.value)}
                data-testid="checkout-neighborhood"
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              />
            </div>

            <div>
              <label htmlFor="delivery-slot" className="block text-sm font-medium">
                {t('slot')}
              </label>
              <select
                id="delivery-slot"
                value={preferredDeliverySlot}
                onChange={(e) =>
                  setPreferredDeliverySlot(
                    e.target.value as 'anytime' | 'morning' | 'afternoon' | 'evening',
                  )
                }
                className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
              >
                <option value="anytime">{t('slotAnytime')}</option>
                <option value="morning">{t('slotMorning')}</option>
                <option value="afternoon">{t('slotAfternoon')}</option>
                <option value="evening">{t('slotEvening')}</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="delivery-landmark" className="block text-sm font-medium">
              {t('landmark')}
            </label>
            <input
              id="delivery-landmark"
              type="text"
              required
              value={deliveryLandmark}
              onChange={(e) => setDeliveryLandmark(e.target.value)}
              placeholder={t('landmarkPlaceholder')}
              data-testid="checkout-landmark"
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
            />
          </div>

          <div>
            <label htmlFor="delivery-address" className="block text-sm font-medium">
              {t('addressLine')}
            </label>
            <input
              id="delivery-address"
              type="text"
              value={deliveryAddressLine}
              onChange={(e) => setDeliveryAddressLine(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2.5 text-base"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleShareLocation}
              className="touch-target rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-4 py-2 text-sm text-[var(--color-aubergine)]"
            >
              {t('shareLocation')}
            </button>
            {deliveryLat !== null && deliveryLng !== null && (
              <span className="text-xs text-[var(--color-succes)]">
                {t('locationCaptured', { lat: deliveryLat, lng: deliveryLng })}
              </span>
            )}
          </div>

          <div>
            <label htmlFor="delivery-instructions" className="block text-sm font-medium">
              {t('instructions')}
            </label>
            <textarea
              id="delivery-instructions"
              rows={2}
              maxLength={500}
              value={deliveryInstructions}
              onChange={(e) => setDeliveryInstructions(e.target.value)}
              className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2 text-base"
            />
          </div>

          {isForSomeoneElse && (
            <div className="space-y-3 border-t border-[var(--color-pierre)] pt-4">
              <h3 className="font-display text-lg text-[var(--color-aubergine)]">
                {t('giftOptionsTitle')}
              </h3>
              <div>
                <label htmlFor="gift-message" className="block text-sm font-medium">
                  {t('giftMessage')}
                </label>
                <textarea
                  id="gift-message"
                  rows={2}
                  maxLength={280}
                  value={giftMessage}
                  onChange={(e) => setGiftMessage(e.target.value)}
                  data-testid="checkout-gift-message"
                  className="mt-1 w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/50 px-3.5 py-2 text-base"
                />
              </div>
              <label className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={hidePricesOnSlip}
                  onChange={(e) => setHidePricesOnSlip(e.target.checked)}
                  data-testid="checkout-hide-prices"
                  className="h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('hidePricesOnSlip')}</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={isSurprise}
                  onChange={(e) => setIsSurprise(e.target.checked)}
                  data-testid="checkout-is-surprise"
                  className="h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('isSurprise')}</span>
              </label>
            </div>
          )}
        </section>

        {/* 4. Paiement */}
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
          <h2 className="font-display text-2xl text-[var(--color-aubergine)]">
            {t('paymentTitle')}
          </h2>

          {!isForSomeoneElse ? (
            <div className="space-y-2.5">
              <label className="flex cursor-pointer items-start gap-3 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-3.5 text-sm">
                <input
                  type="radio"
                  name="paymentChoice"
                  checked={paymentChoice === 'self_cod'}
                  onChange={() => setPaymentChoice('self_cod')}
                  className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('paySelfOnDelivery')}</span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-3.5 text-sm">
                <input
                  type="radio"
                  name="paymentChoice"
                  checked={paymentChoice === 'self_prepay'}
                  onChange={() => setPaymentChoice('self_prepay')}
                  className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('paySelfBeforeDispatch')}</span>
              </label>
            </div>
          ) : (
            <div className="space-y-2.5">
              <label className="flex cursor-pointer items-start gap-3 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-3.5 text-sm">
                <input
                  type="radio"
                  name="paymentChoice"
                  checked={paymentChoice === 'gift_buyer_prepay'}
                  onChange={() => setPaymentChoice('gift_buyer_prepay')}
                  data-testid="checkout-pay-gift-prepay"
                  className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('payGiftBuyerBefore')}</span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)]/40 p-3.5 text-sm">
                <input
                  type="radio"
                  name="paymentChoice"
                  checked={paymentChoice === 'gift_recipient_cod'}
                  onChange={() => setPaymentChoice('gift_recipient_cod')}
                  className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
                />
                <span>{t('payGiftRecipient')}</span>
              </label>
            </div>
          )}
        </section>
      </div>

      {/* 5. Récapitulatif serveur & Soumission */}
      <aside className="h-fit space-y-5 rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-6 lg:sticky lg:top-24 lg:col-span-5">
        <h2 className="font-display text-2xl text-[var(--color-aubergine)]">{t('summaryTitle')}</h2>

        <ul className="space-y-2.5 border-b border-[var(--color-pierre)] pb-4 text-sm">
          {cart.lines.map((l) => (
            <li key={l.variantId} className="flex justify-between gap-3">
              <span>
                {l.quantity} × {l.productName}{' '}
                <span className="text-[var(--color-encre-douce)]">({l.formatLabel})</span>
              </span>
              <span className="font-medium whitespace-nowrap">{l.lineTotalFormatted}</span>
            </li>
          ))}
        </ul>

        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-[var(--color-encre-douce)]">{tCart('subtotal')}</span>
            <span>{cart.subtotalFormatted}</span>
          </div>
          {cart.discountXof > 0 && cart.discountFormatted && (
            <div
              data-testid="checkout-discount"
              className="flex justify-between text-[var(--color-succes)] font-medium"
            >
              <span>Remise ({cart.promoCode})</span>
              <span>- {cart.discountFormatted}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[var(--color-encre-douce)]">
              {tCart('shipping')} ({selectedZone?.name ?? ''})
            </span>
            <span>{cart.shippingFeeFormatted ?? selectedZone?.feeFormatted ?? '—'}</span>
          </div>
          <div className="flex justify-between border-t border-[var(--color-fil-or)] pt-3 text-base">
            <span className="font-medium">{tCart('total')}</span>
            <span
              data-testid="checkout-total"
              className="font-display text-2xl text-[var(--color-aubergine)]"
            >
              {cart.totalFormatted}
            </span>
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--color-pierre)] pt-4">
          <label htmlFor="checkout-promo" className="block text-xs font-medium text-[var(--color-encre-douce)]">
            Code avantage (optionnel)
          </label>
          <div className="flex gap-2">
            <input
              id="checkout-promo"
              type="text"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value)}
              placeholder="Ex. BIENVENUE10"
              data-testid="checkout-promo-input"
              className="min-w-0 flex-1 rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm uppercase"
            />
            {appliedPromoCode ? (
              <button
                type="button"
                onClick={() => void handleRemovePromo()}
                data-testid="checkout-promo-remove"
                className="touch-target rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-xs font-medium text-[var(--color-encre)]"
              >
                Retirer
              </button>
            ) : (
              <button
                type="button"
                disabled={promoApplying || !promoInput.trim()}
                onClick={() => void handleApplyPromo()}
                data-testid="checkout-promo-apply"
                className="touch-target rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] px-3.5 py-2 text-xs font-medium text-[var(--color-aubergine)] disabled:opacity-50"
              >
                {promoApplying ? '…' : 'Appliquer'}
              </button>
            )}
          </div>
          {promoError && (
            <p role="alert" className="text-xs text-[var(--color-alerte)]">
              {promoError}
            </p>
          )}
        </div>

        <div className="space-y-2.5 border-t border-[var(--color-pierre)] pt-4 text-sm">
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              required
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              data-testid="checkout-terms"
              className="mt-1 h-4 w-4 accent-[var(--color-aubergine)]"
            />
            <span>
              {t('acceptTermsPrefix')}
              <Link href="/cgv" target="_blank" className="text-[var(--color-aubergine)] underline">
                {t('termsLink')}
              </Link>
              {t('acceptTermsAnd')}
              <Link
                href="/confidentialite"
                target="_blank"
                className="text-[var(--color-aubergine)] underline"
              >
                {t('privacyLink')}
              </Link>
              .
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-[var(--color-encre-douce)]">
            <input
              type="checkbox"
              checked={marketingWhatsappOptIn}
              onChange={(e) => setMarketingWhatsappOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--color-aubergine)]"
            />
            <span>{t('marketingWhatsapp')}</span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-[var(--color-encre-douce)]">
            <input
              type="checkbox"
              checked={marketingEmailOptIn}
              onChange={(e) => setMarketingEmailOptIn(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--color-aubergine)]"
            />
            <span>{t('marketingEmail')}</span>
          </label>
        </div>

        {priceChangedNotice && (
          <div
            role="alert"
            className="rounded-[4px] border border-[var(--color-fil-or)] bg-[var(--color-karite)] p-3 text-sm"
          >
            <p className="font-medium text-[var(--color-aubergine)]">{t('priceChangedTitle')}</p>
            <p className="text-xs text-[var(--color-encre-douce)]">{t('priceChangedBody')}</p>
          </div>
        )}

        {errorMsg && (
          <p
            role="alert"
            data-testid="checkout-error"
            className="rounded-[4px] border border-[var(--color-alerte)] bg-[var(--color-karite)] px-3 py-2.5 text-sm text-[var(--color-alerte)]"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !quoteReadyForZone || cart.shippingFeeXof === null}
          data-testid="checkout-submit"
          className="touch-target flex w-full items-center justify-center rounded-[4px] bg-[var(--color-aubergine)] px-6 py-4 text-base font-medium text-[var(--color-karite)] transition-opacity hover:opacity-95 disabled:opacity-50"
        >
          {submitting ? t('submitting') : t('submit', { total: cart.totalFormatted })}
        </button>
      </aside>
    </form>
  )
}
