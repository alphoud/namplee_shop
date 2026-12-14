import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../../_lib/http'

export const dynamic = 'force-dynamic'

const reorderBodySchema = z
  .object({
    zoneId: z.string().nullable().optional(),
  })
  .optional()

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)
  if (!session) {
    return jsonError(domainError('UNAUTHORIZED', 'Veuillez vous connecter.'))
  }

  let zoneId: string | null = null
  const text = await request.text()
  if (text.trim().length > 0) {
    try {
      const parsed = reorderBodySchema.safeParse(JSON.parse(text))
      if (parsed.success) {
        zoneId = parsed.data?.zoneId ?? null
      }
    } catch {
      return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
    }
  }

  const { id } = await context.params
  const payload = await container.getPayloadClient()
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

  const result = await container.customerAccountService.reorderOrder(session, {
    orderIdOrNumber: id,
    zoneId,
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

  return NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
