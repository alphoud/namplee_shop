import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { CART_COOKIE_NAME, hashToken, jsonError } from '../_lib/http'

export const dynamic = 'force-dynamic'

async function loadPricingSettings() {
  const payload = await getContainer().getPayloadClient()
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

  return {
    maxQtyPerLine: shop.max_qty_per_line ?? 10,
    maxItemsPerOrder: shop.max_items_per_order ?? 20,
    vatRegistered: Boolean(biz.vat_registered),
    vatRateBps: biz.vat_rate_bps ?? 1800,
  }
}

export async function GET(request: NextRequest) {
  const rawToken = request.cookies.get(CART_COOKIE_NAME)?.value ?? null
  const zoneId = request.nextUrl.searchParams.get('zoneId')
  const promoCode = request.nextUrl.searchParams.get('promoCode')

  const container = getContainer()
  const [settings, session] = await Promise.all([
    loadPricingSettings(),
    container.customerAuth.getSession(request.headers),
  ])
  const result = await container.cartService.getCartView({
    tokenHash: rawToken ? hashToken(rawToken) : null,
    customerUserId: session?.userId ?? null,
    zoneId,
    promoCode,
    settings,
  })

  if (!result.ok) {
    return jsonError(result.error)
  }

  return NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
