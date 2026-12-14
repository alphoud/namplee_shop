import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { CommercialDocumentService } from '@/modules/legal'
import { ALLOWED_ORDER_TRANSITIONS } from '@/modules/orders'
import { domainError, isUuid, Money } from '@/modules/shared'
import { jsonError } from '../../../_lib/http'
import { requireAdminSession } from '../../_lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const { id } = await context.params
  if (!isUuid(id)) {
    return jsonError(domainError('VALIDATION_ERROR', 'Identifiant commande invalide.'))
  }

  const container = getContainer()
  const order = await container.orderRepository.findById(id)
  if (!order) {
    return jsonError(domainError('NOT_FOUND', 'Commande introuvable.'))
  }

  const payload = await container.getPayloadClient()
  const [activeShipment, timeline, documents, couriersRes, providersRes] = await Promise.all([
    container.orderRepository.getActiveShipment(order.id),
    container.orderRepository.listOrderEvents(order.id),
    container.orderRepository.listCommercialDocuments(order.id),
    payload.find({
      collection: 'couriers',
      where: { active: { equals: true } },
      limit: 50,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'delivery_providers',
      where: { active: { equals: true } },
      limit: 20,
      overrideAccess: true,
    }),
  ])

  const deliverySlip = CommercialDocumentService.buildDeliverySlip(order)

  return NextResponse.json(
    {
      order: {
        ...order,
        totalFormatted: Money.of(order.totalXof).format(),
        subtotalFormatted: Money.of(order.subtotalXof).format(),
        shippingFeeFormatted: Money.of(order.shippingFeeXof).format(),
      },
      activeShipment,
      timeline,
      documents,
      allowedNextStatuses: ALLOWED_ORDER_TRANSITIONS[order.status],
      deliverySlip,
      couriers: (couriersRes.docs as unknown as Array<Record<string, unknown>>).map((c) => ({
        id: String(c.id),
        name: String(c.name ?? ''),
        phoneE164: String(c.phone_e164 ?? ''),
      })),
      providers: (providersRes.docs as unknown as Array<Record<string, unknown>>).map((p) => ({
        code: String(p.code ?? ''),
        name: String(p.name ?? ''),
        mode: String(p.mode ?? 'manual'),
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
