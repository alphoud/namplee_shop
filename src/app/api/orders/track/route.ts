import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { hashIp } from '@/modules/orders'
import { domainError, Money, parseBuyerPhone } from '@/modules/shared'
import { jsonError } from '../../_lib/http'

export const dynamic = 'force-dynamic'

const trackSchema = z.object({
  orderNumber: z.string().trim().min(5).max(40),
  phone: z.string().trim().min(6).max(30),
})

/**
 * POST /api/orders/track (§9.5) :
 * Vérifie numéro de commande + téléphone acheteur ou destinataire.
 * N'expose aucune PII hors prénoms. Rate limit 10/h/IP (§12.4).
 */
export async function POST(request: NextRequest) {
  const container = getContainer()
  const ip =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    '127.0.0.1'
  const ipHashed = hashIp(ip, container.env.IP_HASH_SALT)

  const rate = await container.rateLimiter.consume(`track:ip:${ipHashed}`, 10, 3600)
  if (!rate.allowed) {
    return jsonError(
      domainError('RATE_LIMITED', 'Trop de consultations. Veuillez patienter.', {
        retryAfterSec: rate.retryAfterSec,
      }),
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = trackSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Numéro de commande ou téléphone invalide.'))
  }

  const parsedPhone = parseBuyerPhone(parsed.data.phone)
  if (!parsedPhone.ok) {
    return jsonError(domainError('NOT_FOUND', 'Commande introuvable.'))
  }

  const order = await container.orderRepository.findByOrderNumber(
    parsed.data.orderNumber.toUpperCase(),
  )
  if (
    !order ||
    (order.buyerPhoneE164 !== parsedPhone.value.e164 &&
      order.recipientPhoneE164 !== parsedPhone.value.e164)
  ) {
    return jsonError(domainError('NOT_FOUND', 'Commande introuvable pour ces informations.'))
  }

  const events = await container.orderRepository.listOrderEvents(order.id)

  return NextResponse.json(
    {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      recipientFirstName: order.recipientName.split(/\s+/)[0] ?? order.recipientName,
      deliveryCommune: order.deliveryCommune,
      totalFormatted: Money.of(order.totalXof).format(),
      placedAt: order.placedAt,
      confirmedAt: order.confirmedAt,
      dispatchedAt: order.dispatchedAt,
      deliveredAt: order.deliveredAt,
      timeline: events
        .filter((e) => e.type === 'status_changed' || e.type === 'buyer_confirmed')
        .map((e) => ({
          type: e.type,
          status: e.toStatus,
          at: e.createdAt,
        })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
