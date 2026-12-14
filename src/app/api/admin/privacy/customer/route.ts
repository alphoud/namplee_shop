import { eq, or } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import {
  backInStockRequests,
  consentRecords,
  contactReputation,
  notifications,
  orders,
} from '@/adapters/db/drizzle/schema'
import { domainError, parseBuyerPhone } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../../_lib/auth'

export const dynamic = 'force-dynamic'

const privacySchema = z.object({
  action: z.enum(['export', 'anonymize']),
  phone: z.string().trim().min(6).optional(),
  email: z.string().trim().email().optional(),
})

/**
 * Procédure admin MVP d'export et d'anonymisation des données personnelles (CDP / RGPD, §12.6 & §17 étape 1.13).
 * Strictement réservée au rôle `owner`.
 * L'anonymisation efface les coordonnées personnelles tout en préservant l'intégrité comptable OHADA (totaux, dates, statuts).
 */
export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const auth = await requireAdminSession(request.headers, ['owner'])
  if (!auth.ok) return jsonError(auth.error)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = privacySchema.safeParse(body)
  if (!parsed.success || (!parsed.data.phone && !parsed.data.email)) {
    return jsonError(
      domainError('VALIDATION_ERROR', 'Indiquez un numéro de téléphone ou un email à traiter.'),
    )
  }

  let phoneE164: string | null = null
  if (parsed.data.phone) {
    const pRes = parseBuyerPhone(parsed.data.phone)
    if (!pRes.ok) return jsonError(pRes.error)
    phoneE164 = pRes.value.e164
  }
  const email = parsed.data.email?.toLowerCase() ?? null
  const db = getCommerceDb()

  const orderConditions = [
    ...(phoneE164
      ? [eq(orders.buyerPhoneE164, phoneE164), eq(orders.recipientPhoneE164, phoneE164)]
      : []),
    ...(email ? [eq(orders.buyerEmail, email)] : []),
  ]

  const matchedOrders = await db
    .select()
    .from(orders)
    .where(orderConditions.length === 1 ? orderConditions[0]! : or(...orderConditions))

  const contactValues = [phoneE164, email].filter((v): v is string => Boolean(v))

  if (parsed.data.action === 'export') {
    const bisConditions = contactValues.map((c) => eq(backInStockRequests.contact, c))
    const bisRows =
      bisConditions.length > 0
        ? await db
            .select()
            .from(backInStockRequests)
            .where(bisConditions.length === 1 ? bisConditions[0]! : or(...bisConditions))
        : []

    const consentConditions = contactValues.map((c) => eq(consentRecords.subjectRef, c))
    const consents =
      consentConditions.length > 0
        ? await db
            .select()
            .from(consentRecords)
            .where(consentConditions.length === 1 ? consentConditions[0]! : or(...consentConditions))
        : []

    await recordAdminAudit({
      admin: auth.value,
      action: 'privacy.export',
      entityType: 'subject',
      entityId: phoneE164 ?? email ?? 'unknown',
      diff: { ordersCount: matchedOrders.length, backInStockCount: bisRows.length },
    })

    return NextResponse.json(
      {
        exportedAt: new Date().toISOString(),
        orders: matchedOrders.map((o) => ({
          orderNumber: o.orderNumber,
          status: o.status,
          placedAt: o.placedAt,
          totalXof: o.totalXof,
          buyerName: o.buyerName,
          buyerPhoneE164: o.buyerPhoneE164,
          buyerEmail: o.buyerEmail,
          recipientName: o.recipientName,
          recipientPhoneE164: o.recipientPhoneE164,
          deliveryCommune: o.deliveryCommune,
        })),
        backInStockRequests: bisRows,
        consents,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  // Action anonymize : préserve les montants et dates comptables OHADA, efface les PII
  const now = new Date()
  let anonymizedOrders = 0
  for (const ord of matchedOrders) {
    const isBuyerMatch =
      (phoneE164 && ord.buyerPhoneE164 === phoneE164) || (email && ord.buyerEmail === email)
    const isRecipientMatch = Boolean(phoneE164 && ord.recipientPhoneE164 === phoneE164)

    await db
      .update(orders)
      .set({
        ...(isBuyerMatch
          ? {
              buyerName: 'Client anonymisé',
              buyerPhoneE164: '+00000000000',
              buyerEmail: null,
              clientIpHash: null,
            }
          : {}),
        ...(isRecipientMatch
          ? {
              recipientName: 'Destinataire anonymisé',
              recipientPhoneE164: '+221000000000',
              recipientAltPhoneE164: null,
              deliveryAddressLine: null,
              deliveryLandmark: 'Anonymisé',
              deliveryInstructions: null,
              giftMessage: null,
            }
          : {}),
        updatedAt: now,
      })
      .where(eq(orders.id, ord.id))
    anonymizedOrders += 1
  }

  if (contactValues.length > 0) {
    const bisConds = contactValues.map((c) => eq(backInStockRequests.contact, c))
    await db
      .delete(backInStockRequests)
      .where(bisConds.length === 1 ? bisConds[0]! : or(...bisConds))

    const notifConds = contactValues.map((c) => eq(notifications.recipient, c))
    await db
      .update(notifications)
      .set({ recipient: 'anonymized' })
      .where(notifConds.length === 1 ? notifConds[0]! : or(...notifConds))
  }

  if (phoneE164) {
    await db.delete(contactReputation).where(eq(contactReputation.phoneE164, phoneE164))
  }

  await recordAdminAudit({
    admin: auth.value,
    action: 'privacy.anonymize',
    entityType: 'subject',
    entityId: 'anonymized',
    diff: { anonymizedOrders },
  })

  return NextResponse.json(
    { ok: true, anonymizedOrders },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
