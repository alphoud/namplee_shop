'use client'

import Link from 'next/link'
import React, { useCallback, useEffect, useState } from 'react'

interface OrderDetailPayload {
  order: {
    id: string
    orderNumber: string
    status: string
    version: number
    buyerName: string
    buyerPhoneE164: string
    buyerEmail: string | null
    isForSomeoneElse: boolean
    isSurprise: boolean
    recipientName: string
    recipientPhoneE164: string
    deliveryZoneName: string
    deliveryCommune: string
    deliveryNeighborhood: string
    deliveryLandmark: string
    giftMessage: string | null
    hidePricesOnSlip: boolean
    buyerConfirmedAt: string | null
    recipientConfirmedAt: string | null
    paymentTiming: 'on_delivery' | 'before_dispatch'
    paymentStatus: string
    totalXof: number
    totalFormatted: string
    items: Array<{
      id: string
      productName: string
      formatLabel: string
      quantity: number
      lineTotalXof: number
    }>
  }
  activeShipment: {
    id: string
    method: string
    courierName: string | null
    providerCode: string | null
    providerReference: string | null
    status: string
    cashToCollectXof: number
  } | null
  allowedNextStatuses: string[]
  couriers: Array<{ id: string; name: string; phoneE164: string }>
  providers: Array<{ code: string; name: string; mode: string }>
  timeline: Array<{ id: string; type: string; toStatus: string | null; createdAt: string }>
  documents?: Array<{ id: string; type: string; number: string | null; issuedAt: string }>
}

function waLink(phoneE164: string, message: string): string {
  const digits = phoneE164.replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

export function OrderDetailClient({ orderId }: { readonly orderId: string }) {
  const [data, setData] = useState<OrderDetailPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [waCode, setWaCode] = useState('')
  const [shipMethod, setShipMethod] = useState<'internal_courier' | 'external_provider'>(
    'internal_courier',
  )
  const [courierId, setCourierId] = useState('')
  const [providerCode, setProviderCode] = useState('yango')
  const [providerRef, setProviderRef] = useState('')
  const [providerUrl, setProviderUrl] = useState('')
  const [payMethod, setPayMethod] = useState<'cash' | 'wave_transfer' | 'orange_money_transfer'>(
    'wave_transfer',
  )
  const [payRef, setPayRef] = useState('')
  const [cancelReason, setCancelReason] = useState<'buyer_request' | 'unreachable' | 'admin_other'>(
    'buyer_request',
  )
  const [receiptNumber, setReceiptNumber] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    const res = await fetch(`/api/admin/orders/${orderId}`, { cache: 'no-store' })
    if (res.ok) {
      const json = (await res.json()) as OrderDetailPayload
      setData(json)
      if (!courierId && json.couriers[0]) {
        setCourierId(json.couriers[0].id)
      }
    }
    setLoading(false)
  }, [orderId, courierId])

  useEffect(() => {
    void reload()
  }, [reload])

  async function runAction(payload: Record<string, unknown>, successMsg: string) {
    setBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = (await res.json()) as {
        receipt?: { number?: string | null }
        error?: { message?: string }
      }
      if (!res.ok) {
        setError(json.error?.message ?? 'Action refusée.')
        return
      }
      if (json.receipt?.number) {
        setReceiptNumber(json.receipt.number)
      }
      setFeedback(successMsg)
      await reload()
    } catch {
      setError('Connexion interrompue.')
    } finally {
      setBusy(false)
    }
  }

  if (loading || !data) {
    return <p className="py-10 text-sm text-[var(--color-encre-douce)]">Chargement de la fiche…</p>
  }

  const { order, activeShipment, allowedNextStatuses, couriers, timeline } = data
  const buyerFirst = order.buyerName.split(/\s+/)[0] ?? order.buyerName
  const recipientFirst = order.recipientName.split(/\s+/)[0] ?? order.recipientName

  const canDispatch =
    allowedNextStatuses.includes('out_for_delivery') &&
    Boolean(order.recipientConfirmedAt) &&
    (order.paymentTiming !== 'before_dispatch' || order.paymentStatus === 'paid') &&
    (activeShipment?.status === 'assigned' || activeShipment?.status === 'picked_up')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/atelier/commandes" className="text-xs text-[var(--color-aubergine)] underline">
            ← Toutes les commandes
          </Link>
          <h1 className="font-display mt-1 text-3xl text-[var(--color-aubergine)]">
            {order.orderNumber}
          </h1>
          <p className="text-sm text-[var(--color-encre-douce)]">
            Statut : <strong data-testid="atelier-order-status">{order.status}</strong> · Paiement :{' '}
            <strong data-testid="atelier-payment-status">{order.paymentStatus}</strong> (
            {order.paymentTiming === 'before_dispatch' ? 'avant départ' : 'à la livraison'}) ·{' '}
            <strong>{order.totalFormatted}</strong>
          </p>
        </div>

        <Link
          href={`/admin/atelier/commandes/${order.id}/bon-livraison`}
          data-testid="atelier-delivery-slip-link"
          className="touch-target inline-flex items-center justify-center rounded-[4px] border border-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-aubergine)]"
        >
          Bon de livraison {order.hidePricesOnSlip ? '(sans prix)' : ''}
        </Link>
      </div>

      {feedback && (
        <p
          role="status"
          className="rounded-[4px] border border-[var(--color-succes)] bg-[var(--color-lin)] px-4 py-3 text-sm font-medium text-[var(--color-succes)]"
        >
          {feedback}
          {receiptNumber ? ` — Reçu émis : ${receiptNumber}` : ''}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-[4px] border border-[var(--color-alerte)] bg-[var(--color-lin)] px-4 py-3 text-sm text-[var(--color-alerte)]"
        >
          {error}
        </p>
      )}

      {order.isSurprise && (
        <div className="rounded-[6px] border border-[var(--color-alerte)] bg-[var(--color-lin)] p-4 text-sm font-medium text-[var(--color-alerte)]">
          Commande surprise : ne pas dévoiler le contenu au destinataire lors de l&apos;appel.
        </div>
      )}

      {/* Blocs Acheteur & Destinataire + boutons Appeler / WhatsApp Annexe D */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
          <h2 className="font-display text-xl text-[var(--color-aubergine)]">Acheteur</h2>
          <p className="text-sm">
            <strong>{order.buyerName}</strong> · {order.buyerPhoneE164}
          </p>
          <p className="text-xs text-[var(--color-encre-douce)]">
            Confirmation acheteur :{' '}
            {order.buyerConfirmedAt ? 'Confirmé ✓' : 'En attente de confirmation'}
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${order.buyerPhoneE164}`}
              className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3.5 py-2 text-xs font-medium"
            >
              Appeler
            </a>
            <a
              href={waLink(
                order.buyerPhoneE164,
                `Bonjour ${buyerFirst}, c'est Namp'lee. Pouvez-vous confirmer votre commande ${order.orderNumber} (${order.totalFormatted}) ? Répondez simplement « Waaw ».`,
              )}
              target="_blank"
              rel="noreferrer"
              className="touch-target inline-flex items-center rounded-[4px] bg-[var(--color-aubergine)] px-3.5 py-2 text-xs font-medium text-[var(--color-karite)]"
            >
              WhatsApp confirmation
            </a>
          </div>
        </section>

        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
          <h2 className="font-display text-xl text-[var(--color-aubergine)]">Destinataire</h2>
          <p className="text-sm">
            <strong>{order.recipientName}</strong> · {order.recipientPhoneE164}
          </p>
          <p className="text-sm text-[var(--color-encre-douce)]">
            {order.deliveryCommune} — {order.deliveryNeighborhood} ({order.deliveryLandmark})
          </p>
          <p className="text-xs text-[var(--color-encre-douce)]">
            Destinataire joint :{' '}
            <strong data-testid="atelier-recipient-confirmed">
              {order.recipientConfirmedAt ? 'Oui ✓' : 'Pas encore joint'}
            </strong>
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${order.recipientPhoneE164}`}
              className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3.5 py-2 text-xs font-medium"
            >
              Appeler destinataire
            </a>
            <a
              href={waLink(
                order.recipientPhoneE164,
                `Bonjour ${recipientFirst}, ici Namp'lee. ${
                  order.isForSomeoneElse
                    ? 'Un proche vous a fait une commande.'
                    : `Votre commande ${order.orderNumber} est prête.`
                } Quand et où pouvons-nous vous livrer ?`,
              )}
              target="_blank"
              rel="noreferrer"
              className="touch-target inline-flex items-center rounded-[4px] border border-[var(--color-aubergine)] px-3.5 py-2 text-xs font-medium text-[var(--color-aubergine)]"
            >
              WhatsApp destinataire
            </a>
          </div>
        </section>
      </div>

      {/* Actions de confirmation */}
      <section className="rounded-[6px] border border-[var(--color-fil-or)] bg-[var(--color-lin)] p-5 space-y-4">
        <h2 className="font-display text-xl text-[var(--color-aubergine)]">
          Confirmations &amp; progression
        </h2>

        <div className="flex flex-wrap gap-3">
          {order.status === 'pending_confirmation' && (
            <>
              <input
                type="text"
                value={waCode}
                onChange={(e) => setWaCode(e.target.value)}
                placeholder="Code WhatsApp (optionnel)"
                className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={busy}
                data-testid="atelier-confirm-buyer-btn"
                onClick={() =>
                  void runAction(
                    {
                      action: 'confirm_buyer',
                      expectedVersion: order.version,
                      method: waCode ? 'whatsapp' : 'phone_call',
                      ...(waCode ? { verificationCode: waCode } : {}),
                    },
                    'Commande confirmée.',
                  )
                }
                className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)]"
              >
                Confirmé acheteur ✓
              </button>
            </>
          )}

          {!order.recipientConfirmedAt && order.status !== 'cancelled' && order.status !== 'delivered' && (
            <button
              type="button"
              disabled={busy}
              data-testid="atelier-confirm-recipient-btn"
              onClick={() =>
                void runAction(
                  {
                    action: 'confirm_recipient',
                    expectedVersion: order.version,
                    method: 'phone_call',
                  },
                  'Destinataire marqué comme joint.',
                )
              }
              className="touch-target rounded-[4px] border border-[var(--color-aubergine)] bg-[var(--color-karite)] px-4 py-2.5 text-sm font-medium text-[var(--color-aubergine)]"
            >
              Destinataire joint ✓
            </button>
          )}

          {allowedNextStatuses.includes('preparing') && (
            <button
              type="button"
              disabled={busy}
              data-testid="atelier-btn-preparing"
              onClick={() =>
                void runAction(
                  {
                    action: 'advance_preparation',
                    expectedVersion: order.version,
                    toStatus: 'preparing',
                  },
                  'Passage en préparation.',
                )
              }
              className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              Démarrer préparation
            </button>
          )}

          {allowedNextStatuses.includes('ready_for_dispatch') && order.status === 'preparing' && (
            <button
              type="button"
              disabled={busy}
              data-testid="atelier-btn-ready"
              onClick={() =>
                void runAction(
                  {
                    action: 'advance_preparation',
                    expectedVersion: order.version,
                    toStatus: 'ready_for_dispatch',
                  },
                  'Commande prête à partir.',
                )
              }
              className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              Marquer prête à partir
            </button>
          )}

          {allowedNextStatuses.includes('out_for_delivery') && (
            <button
              type="button"
              disabled={busy || !canDispatch}
              data-testid="atelier-btn-dispatch"
              onClick={() =>
                void runAction(
                  { action: 'dispatch', expectedVersion: order.version },
                  'Commande partie en livraison.',
                )
              }
              className="touch-target rounded-[4px] bg-[var(--color-succes)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)] disabled:opacity-40"
            >
              Départ en livraison
            </button>
          )}

          {allowedNextStatuses.includes('delivered') && (
            <button
              type="button"
              disabled={busy}
              data-testid="atelier-btn-delivered"
              onClick={() =>
                void runAction(
                  {
                    action: 'complete_delivery',
                    expectedVersion: order.version,
                    ...(order.paymentStatus !== 'paid'
                      ? {
                          codPayment: {
                            method: 'cash',
                            amountXof: order.totalXof,
                          },
                        }
                      : {}),
                  },
                  'Commande livrée et reçu émis.',
                )
              }
              className="touch-target rounded-[4px] bg-[var(--color-succes)] px-5 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              {order.paymentStatus !== 'paid'
                ? `Livré + encaissé (${order.totalFormatted})`
                : 'Marquer livré ✓'}
            </button>
          )}

          {allowedNextStatuses.includes('delivery_failed') && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  {
                    action: 'fail_delivery',
                    expectedVersion: order.version,
                    failureReason: 'recipient_unreachable',
                  },
                  'Échec de livraison enregistré.',
                )
              }
              className="touch-target rounded-[4px] border border-[var(--color-alerte)] px-4 py-2.5 text-sm text-[var(--color-alerte)]"
            >
              Échec livraison
            </button>
          )}

          {order.status === 'delivery_failed' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    { action: 'retry_delivery', expectedVersion: order.version },
                    'Nouvelle tentative programmée.',
                  )
                }
                className="touch-target rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm text-[var(--color-karite)]"
              >
                Reprogrammer livraison
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    { action: 'return_to_workshop', expectedVersion: order.version, intact: true },
                    'Retour atelier (intact) enregistré.',
                  )
                }
                className="touch-target rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-karite)] px-4 py-2.5 text-sm"
              >
                Retour atelier (remettre en stock)
              </button>
            </>
          )}
        </div>
      </section>

      {/* Affectation livraison & Paiement manuel */}
      <div className="grid gap-4 md:grid-cols-2">
        {['confirmed', 'preparing', 'ready_for_dispatch'].includes(order.status) && (
          <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              Expédition (livreur interne ou Yango)
            </h2>
            {activeShipment && (
              <p className="text-xs text-[var(--color-succes)]">
                Actuelle : {activeShipment.method} ·{' '}
                {activeShipment.courierName ?? activeShipment.providerCode} ({activeShipment.status})
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShipMethod('internal_courier')}
                data-testid="atelier-ship-internal"
                className={`touch-target flex-1 rounded-[4px] border text-xs font-medium ${
                  shipMethod === 'internal_courier'
                    ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                    : 'border-[var(--color-pierre)] bg-[var(--color-lin)]'
                }`}
              >
                Livreur interne
              </button>
              <button
                type="button"
                onClick={() => setShipMethod('external_provider')}
                data-testid="atelier-ship-yango"
                className={`touch-target flex-1 rounded-[4px] border text-xs font-medium ${
                  shipMethod === 'external_provider'
                    ? 'border-[var(--color-aubergine)] bg-[var(--color-aubergine)] text-[var(--color-karite)]'
                    : 'border-[var(--color-pierre)] bg-[var(--color-lin)]'
                }`}
              >
                Yango / prestataire
              </button>
            </div>

            {shipMethod === 'internal_courier' ? (
              <select
                value={courierId}
                onChange={(e) => setCourierId(e.target.value)}
                data-testid="atelier-courier-select"
                className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
              >
                {couriers.length === 0 && <option value="courier-default">Livreur interne</option>}
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phoneE164})
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  value={providerCode}
                  onChange={(e) => setProviderCode(e.target.value)}
                  placeholder="Code prestataire (ex. yango)"
                  className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  value={providerRef}
                  onChange={(e) => setProviderRef(e.target.value)}
                  data-testid="atelier-yango-ref"
                  placeholder="Référence course Yango"
                  className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
                />
                <input
                  type="url"
                  value={providerUrl}
                  onChange={(e) => setProviderUrl(e.target.value)}
                  placeholder="Lien de suivi (optionnel)"
                  className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
                />
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              data-testid="atelier-assign-shipment-btn"
              onClick={() => {
                const chosenCourier = couriers.find((c) => c.id === courierId)
                void runAction(
                  shipMethod === 'internal_courier'
                    ? {
                        action: 'assign_shipment',
                        method: 'internal_courier',
                        courierId: chosenCourier?.id ?? (courierId || 'courier-default'),
                        courierName: chosenCourier?.name ?? 'Livreur interne',
                        courierPhoneE164: chosenCourier?.phoneE164 ?? '+221770000000',
                      }
                    : {
                        action: 'assign_shipment',
                        method: 'external_provider',
                        providerCode: providerCode || 'yango',
                        providerReference: providerRef || null,
                        providerTrackingUrl: providerUrl || null,
                      },
                  'Expédition assignée.',
                )
              }}
              className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              Enregistrer l&apos;expédition
            </button>
          </section>
        )}

        {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
          <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
            <h2 className="font-display text-xl text-[var(--color-aubergine)]">
              Enregistrer un règlement ({order.totalFormatted})
            </h2>
            <select
              value={payMethod}
              onChange={(e) =>
                setPayMethod(e.target.value as 'cash' | 'wave_transfer' | 'orange_money_transfer')
              }
              data-testid="atelier-payment-method"
              className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
            >
              <option value="wave_transfer">Transfert Wave</option>
              <option value="orange_money_transfer">Transfert Orange Money</option>
              <option value="cash">Espèces</option>
            </select>
            <input
              type="text"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              data-testid="atelier-payment-ref"
              placeholder="Référence transaction (ex. WAVE-123)"
              className="w-full rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={busy}
              data-testid="atelier-record-payment-btn"
              onClick={() =>
                void runAction(
                  {
                    action: 'record_payment',
                    method: payMethod,
                    amountXof: order.totalXof,
                    manualReference: payRef || null,
                    shipmentId: activeShipment?.id ?? null,
                  },
                  'Règlement enregistré.',
                )
              }
              className="touch-target w-full rounded-[4px] bg-[var(--color-aubergine)] px-4 py-2.5 text-sm font-medium text-[var(--color-karite)]"
            >
              Valider règlement {order.totalFormatted}
            </button>
          </section>
        )}
      </div>

      {/* Annulation */}
      {allowedNextStatuses.includes('cancelled') && (
        <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-4 flex flex-wrap items-center gap-3">
          <select
            value={cancelReason}
            onChange={(e) =>
              setCancelReason(e.target.value as 'buyer_request' | 'unreachable' | 'admin_other')
            }
            className="rounded-[4px] border border-[var(--color-pierre)] bg-[var(--color-lin)] px-3 py-2 text-sm"
          >
            <option value="buyer_request">Demande du client</option>
            <option value="unreachable">Injoignable</option>
            <option value="admin_other">Autre motif</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(
                {
                  action: 'cancel',
                  expectedVersion: order.version,
                  reason: cancelReason,
                },
                'Commande annulée et stock libéré.',
              )
            }
            className="touch-target rounded-[4px] border border-[var(--color-alerte)] px-4 py-2 text-sm text-[var(--color-alerte)]"
          >
            Annuler la commande
          </button>
        </section>
      )}

      {/* Documents commerciaux (OHADA — §13.2) */}
      <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg text-[var(--color-aubergine)]">
            Documents commerciaux
          </h2>
          {(order.status === 'delivered' || order.paymentStatus === 'paid') &&
            !(data.documents ?? []).some((d) => d.type === 'invoice') && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction({ action: 'issue_invoice' }, 'Facture fiscale émise.')
                }
                className="touch-target rounded-[4px] border border-[var(--color-aubergine)] px-3 py-1.5 text-xs font-medium text-[var(--color-aubergine)]"
              >
                Émettre une facture (si NINEA actif)
              </button>
            )}
        </div>
        {(data.documents ?? []).length === 0 ? (
          <p className="text-xs text-[var(--color-encre-douce)]">
            Aucun reçu, facture ou avoir émis pour le moment.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--color-pierre)] text-sm">
            {(data.documents ?? []).map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>
                    {doc.type === 'invoice'
                      ? 'Facture'
                      : doc.type === 'credit_note'
                        ? 'Avoir'
                        : 'Reçu'}
                  </strong>{' '}
                  {doc.number ?? ''}
                </span>
                <Link
                  href={`/admin/atelier/commandes/${order.id}/document/${doc.id}`}
                  target="_blank"
                  className="text-xs font-medium text-[var(--color-aubergine)] underline"
                >
                  Ouvrir / imprimer →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Historique */}
      <section className="rounded-[6px] border border-[var(--color-pierre)] bg-[var(--color-karite)] p-5 space-y-2">
        <h2 className="font-display text-lg text-[var(--color-aubergine)]">Historique</h2>
        <ul className="space-y-1.5 text-xs text-[var(--color-encre-douce)]">
          {timeline.map((evt) => (
            <li key={evt.id}>
              {new Date(evt.createdAt).toLocaleString('fr-SN', { timeZone: 'Africa/Dakar' })} —{' '}
              <strong>{evt.type}</strong>
              {evt.toStatus ? ` → ${evt.toStatus}` : ''}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
