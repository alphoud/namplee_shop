import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { CartPricingService } from '@/modules/cart'
import { validateZoneSelection } from '@/modules/fulfillment'
import type { OrderStatus } from '@/modules/orders'
import { domainError, isUuid, Money, uuidv7 } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

const VALID_STATUSES: ReadonlyArray<OrderStatus> = [
  'pending_confirmation',
  'confirmed',
  'preparing',
  'ready_for_dispatch',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'cancelled',
  'returned',
]

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const sp = request.nextUrl.searchParams
  const rawStatus = sp.get('status')
  const phoneFilter = sp.get('phone')?.trim()
  const zoneFilter = sp.get('zoneId')?.trim()
  const status =
    rawStatus && VALID_STATUSES.includes(rawStatus as OrderStatus)
      ? (rawStatus as OrderStatus)
      : undefined

  const allOrders = await getContainer().orderRepository.listOrders({ status, limit: 100 })
  const filtered = allOrders.filter((o) => {
    if (
      phoneFilter &&
      !o.buyerPhoneE164.includes(phoneFilter) &&
      !o.recipientPhoneE164.includes(phoneFilter) &&
      !o.orderNumber.toLowerCase().includes(phoneFilter.toLowerCase())
    ) {
      return false
    }
    if (zoneFilter && o.deliveryZoneId !== zoneFilter) return false
    return true
  })

  return NextResponse.json(
    {
      orders: filtered.map((o) => ({
        ...o,
        totalFormatted: Money.of(o.totalXof).format(),
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}

const adminCreateOrderSchema = z.object({
  channel: z.enum(['phone', 'whatsapp', 'admin']).default('phone'),
  lines: z
    .array(
      z.object({
        variantId: z.string().refine(isUuid, 'Variante invalide'),
        quantity: z.number().int().min(1).max(100),
      }),
    )
    .min(1),
  buyerName: z.string().trim().min(2).max(120),
  buyerPhone: z.string().trim().min(6).max(30),
  buyerEmail: z.string().trim().email().nullable().optional(),
  isForSomeoneElse: z.boolean().default(false),
  isSurprise: z.boolean().optional(),
  recipientName: z.string().trim().max(120).nullable().optional(),
  recipientPhone: z.string().trim().max(30).nullable().optional(),
  deliveryZoneId: z.string().min(1),
  deliveryCommune: z.string().trim().min(1).max(120),
  deliveryNeighborhood: z.string().trim().min(1).max(120),
  deliveryLandmark: z.string().trim().min(2).max(240),
  deliveryInstructions: z.string().trim().max(500).nullable().optional(),
  giftMessage: z.string().trim().max(280).nullable().optional(),
  hidePricesOnSlip: z.boolean().optional(),
  payer: z.enum(['buyer', 'recipient']).default('buyer'),
  paymentMethod: z
    .enum(['cash_on_delivery', 'mobile_money_manual', 'bank_transfer_manual'])
    .default('cash_on_delivery'),
  paymentTiming: z.enum(['on_delivery', 'before_dispatch']).default('on_delivery'),
})

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = adminCreateOrderSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Données invalides.'),
    )
  }

  const container = getContainer()
  const payload = await container.getPayloadClient()
  const [shop, biz, legalDocs, zone] = await Promise.all([
    payload.findGlobal({ slug: 'shop_settings', overrideAccess: true }) as Promise<{
      order_number_prefix?: string
      confirmation_window_hours?: number
      max_unconfirmed_orders_per_phone?: number
      max_qty_per_line?: number
      max_items_per_order?: number
      whatsapp_numbers?: Array<{ e164: string; primary?: boolean }>
    }>,
    payload.findGlobal({ slug: 'business_profile', overrideAccess: true }) as Promise<{
      vat_registered?: boolean
      vat_rate_bps?: number
    }>,
    payload.find({
      collection: 'legal_documents',
      where: { is_current: { equals: true } },
      limit: 10,
      overrideAccess: true,
    }),
    container.shippingConfigReader.getZone(parsed.data.deliveryZoneId),
  ])

  const zoneVal = validateZoneSelection(zone, parsed.data.deliveryCommune)
  if (!zoneVal.ok) return jsonError(zoneVal.error)

  const variants = await container.catalogReader.getSellableVariants(
    parsed.data.lines.map((l) => l.variantId),
  )
  const quoteRes = CartPricingService.quote({
    requestedLines: parsed.data.lines,
    variantsById: new Map(variants.map((v) => [v.variantId, v])),
    zone: zoneVal.value.zone,
    settings: {
      maxQtyPerLine: shop.max_qty_per_line ?? 10,
      maxItemsPerOrder: shop.max_items_per_order ?? 20,
      vatRegistered: Boolean(biz.vat_registered),
      vatRateBps: biz.vat_rate_bps ?? 1800,
    },
  })
  if (!quoteRes.ok) return jsonError(quoteRes.error)

  const docs = legalDocs.docs as unknown as Array<{ type?: string; version?: string }>
  const termsVersion = docs.find((d) => d.type === 'cgv')?.version ?? '1.0.0'
  const privacyVersion = docs.find((d) => d.type === 'confidentialite')?.version ?? '1.0.0'
  const primaryWa =
    shop.whatsapp_numbers?.find((w) => w.primary)?.e164 ??
    shop.whatsapp_numbers?.[0]?.e164 ??
    '+221760210000'

  const created = await container.placeOrderService.placeOrder(
    {
      ...parsed.data,
      locale: 'fr',
      expectedTotalXof: quoteRes.value.total.amountXof,
      expectedQuoteHash: quoteRes.value.quoteHash,
      termsAccepted: true,
      termsVersion,
      privacyVersion,
      idempotencyKey: uuidv7(),
      clientIp: '127.0.0.1',
      createdByAdminId: auth.value.id,
    },
    {
      orderNumberPrefix: shop.order_number_prefix ?? 'NMP',
      confirmationWindowHours: shop.confirmation_window_hours ?? 24,
      maxUnconfirmedOrdersPerPhone: shop.max_unconfirmed_orders_per_phone ?? 2,
      maxQtyPerLine: shop.max_qty_per_line ?? 10,
      maxItemsPerOrder: shop.max_items_per_order ?? 20,
      vatRegistered: Boolean(biz.vat_registered),
      vatRateBps: biz.vat_rate_bps ?? 1800,
      primaryShopWhatsappE164: primaryWa,
      appBaseUrl: container.env.APP_BASE_URL,
      ipHashSalt: container.env.IP_HASH_SALT,
    },
  )

  if (!created.ok) return jsonError(created.error)

  await recordAdminAudit({
    admin: auth.value,
    action: 'order.admin_created',
    entityType: 'order',
    entityId: created.value.order.id,
    diff: { orderNumber: created.value.order.orderNumber, channel: parsed.data.channel },
  })

  return NextResponse.json(
    { order: created.value.order, totalFormatted: created.value.totalFormatted },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  )
}
