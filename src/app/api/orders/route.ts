import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import {
  attachOrderReceiptCookie,
  CART_COOKIE_NAME,
  hashToken,
  jsonError,
  verifyMutationOrigin,
} from '../_lib/http'

export const dynamic = 'force-dynamic'

const placeOrderSchema = z.object({
  lines: z
    .array(
      z.object({
        variantId: z.string().refine(isUuid, 'Identifiant variante invalide'),
        quantity: z.number().int().min(1).max(100),
      }),
    )
    .min(1),
  buyerName: z.string().trim().min(2).max(120),
  buyerPhone: z.string().trim().min(6).max(30),
  buyerEmail: z.string().trim().email().nullable().optional(),
  buyerWhatsapp: z.boolean().optional(),
  isForSomeoneElse: z.boolean(),
  isSurprise: z.boolean().optional(),
  recipientName: z.string().trim().max(120).nullable().optional(),
  recipientPhone: z.string().trim().max(30).nullable().optional(),
  recipientAltPhone: z.string().trim().max(30).nullable().optional(),
  deliveryZoneId: z.string().min(1),
  deliveryCommune: z.string().trim().min(1).max(120),
  deliveryNeighborhood: z.string().trim().min(1).max(120),
  deliveryLandmark: z.string().trim().min(2).max(240),
  deliveryAddressLine: z.string().trim().max(240).nullable().optional(),
  deliveryLat: z.number().min(-90).max(90).nullable().optional(),
  deliveryLng: z.number().min(-180).max(180).nullable().optional(),
  deliveryInstructions: z.string().trim().max(500).nullable().optional(),
  preferredDeliverySlot: z.enum(['morning', 'afternoon', 'evening', 'anytime']).optional(),
  giftMessage: z.string().trim().max(280).nullable().optional(),
  hidePricesOnSlip: z.boolean().optional(),
  payer: z.enum(['buyer', 'recipient']),
  paymentMethod: z.enum(['cash_on_delivery', 'mobile_money_manual', 'bank_transfer_manual']),
  paymentTiming: z.enum(['on_delivery', 'before_dispatch']),
  expectedTotalXof: z.number().int().min(0),
  expectedQuoteHash: z.string().min(16),
  promoCode: z.string().trim().max(24).nullable().optional(),
  termsAccepted: z.boolean(),
  marketingEmailOptIn: z.boolean().optional(),
  marketingWhatsappOptIn: z.boolean().optional(),
  idempotencyKey: z.string().refine(isUuid, "Clé d'idempotence UUID invalide"),
  turnstileToken: z.string().optional(),
})

function extractClientIp(request: NextRequest): string {
  const cfIp = request.headers.get('cf-connecting-ip')
  if (cfIp) return cfIp.trim()
  const xff = request.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0]?.trim() || '127.0.0.1'
  return '127.0.0.1'
}

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = placeOrderSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Données invalides.'),
    )
  }

  const container = getContainer()
  const payload = await container.getPayloadClient()
  const [shop, biz, legalDocs] = await Promise.all([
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
  ])

  const docs = legalDocs.docs as unknown as Array<{ type?: string; version?: string }>
  const termsVersion = docs.find((d) => d.type === 'cgv')?.version ?? '1.0.0'
  const privacyVersion = docs.find((d) => d.type === 'confidentialite')?.version ?? '1.0.0'
  const primaryWa =
    shop.whatsapp_numbers?.find((w) => w.primary)?.e164 ??
    shop.whatsapp_numbers?.[0]?.e164 ??
    '+221760210000'

  const session = await container.customerAuth.getSession(request.headers)
  const rawCartToken = request.cookies.get(CART_COOKIE_NAME)?.value
  let activeCart = session
    ? await container.cartRepository.findActiveByCustomerUserId(session.userId)
    : null
  if (!activeCart && rawCartToken) {
    activeCart = await container.cartRepository.findActiveByTokenHash(hashToken(rawCartToken))
  }

  const result = await container.placeOrderService.placeOrder(
    {
      ...parsed.data,
      channel: 'web',
      locale: 'fr',
      cartId: activeCart?.id ?? null,
      customerUserId: session?.userId ?? null,
      termsVersion,
      privacyVersion,
      clientIp: extractClientIp(request),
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

  if (!result.ok) {
    return jsonError(result.error)
  }

  const response = NextResponse.json(
    {
      orderNumber: result.value.order.orderNumber,
      status: result.value.order.status,
      totalXof: result.value.order.totalXof,
      totalFormatted: result.value.totalFormatted,
      confirmationExpiresAt: result.value.order.confirmationExpiresAt,
      confirmationCode: result.value.confirmationCode,
      confirmationToken: result.value.confirmationToken,
      whatsappConfirmationUrl: result.value.whatsappConfirmationUrl,
      idempotentReplay: result.value.idempotentReplay,
    },
    {
      status: result.value.idempotentReplay ? 200 : 201,
      headers: { 'Cache-Control': 'no-store' },
    },
  )

  attachOrderReceiptCookie(response, {
    orderNumber: result.value.order.orderNumber,
    totalFormatted: result.value.totalFormatted,
    confirmationCode: result.value.confirmationCode,
    confirmationToken: result.value.confirmationToken,
    whatsappConfirmationUrl: result.value.whatsappConfirmationUrl,
    isForSomeoneElse: result.value.order.isForSomeoneElse,
    recipientFirstName:
      result.value.order.recipientName.split(/\s+/)[0] ?? result.value.order.recipientName,
    buyerFirstName: result.value.order.buyerName.split(/\s+/)[0] ?? result.value.order.buyerName,
    buyerName: result.value.order.buyerName,
    buyerPhoneE164: result.value.order.buyerPhoneE164,
    buyerEmail: result.value.order.buyerEmail,
    confirmationExpiresAt: result.value.order.confirmationExpiresAt.toISOString(),
  })

  return response
}
