import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import {
  attachCartCookie,
  CART_COOKIE_NAME,
  generateCartToken,
  hashToken,
  jsonError,
  verifyMutationOrigin,
} from '../../_lib/http'

export const dynamic = 'force-dynamic'

const setCartItemSchema = z.object({
  variantId: z.string().refine(isUuid, 'Identifiant de variante invalide'),
  quantity: z.number().int().min(0).max(100),
  zoneId: z.string().nullable().optional(),
  addedVia: z.enum(['ui', 'assistant']).optional(),
})

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) {
    return jsonError(csrfError)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = setCartItemSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Entrée invalide.'),
    )
  }

  const existingToken = request.cookies.get(CART_COOKIE_NAME)?.value
  const rawToken = existingToken ?? generateCartToken()
  const isNewCookie = !existingToken

  const container = getContainer()
  const [payload, session] = await Promise.all([
    container.getPayloadClient(),
    container.customerAuth.getSession(request.headers),
  ])
  const [shop, biz] = await Promise.all([
    payload.findGlobal({ slug: 'shop_settings', overrideAccess: true }) as Promise<{
      max_qty_per_line?: number
      max_items_per_order?: number
    }>,
    payload.findGlobal({ slug: 'business_profile', overrideAccess: true }) as Promise<{
      vat_registered?: boolean
      vat_rate_bps?: number
    }>,
  ])

  const result = await container.cartService.setItemQuantity({
    tokenHash: session ? null : hashToken(rawToken),
    customerUserId: session?.userId ?? null,
    locale: 'fr',
    variantId: parsed.data.variantId,
    quantity: parsed.data.quantity,
    addedVia: parsed.data.addedVia ?? 'ui',
    zoneId: parsed.data.zoneId ?? null,
    settings: {
      maxQtyPerLine: shop.max_qty_per_line ?? 10,
      maxItemsPerOrder: shop.max_items_per_order ?? 20,
      vatRegistered: Boolean(biz.vat_registered),
      vatRateBps: biz.vat_rate_bps ?? 1800,
    },
  })

  if (!result.ok) {
    return jsonError(result.error)
  }

  const response = NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
  if (isNewCookie && !session) {
    attachCartCookie(response, rawToken)
  }
  return response
}
