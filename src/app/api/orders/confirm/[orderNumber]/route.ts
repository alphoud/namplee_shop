import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

type RouteParams = { params: Promise<{ orderNumber: string }> }

/**
 * GET /api/orders/confirm/[orderNumber]?t=<token>
 * Lecture seule uniquement (§9.2, T-CNF-01) : les aperçus WhatsApp/email ne confirment JAMAIS.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  const { orderNumber } = await params
  const token = request.nextUrl.searchParams.get('t') ?? ''
  if (!token) {
    return jsonError(domainError('CONFIRMATION_INVALID', 'Jeton de confirmation manquant.'))
  }

  const result = await getContainer().orderConfirmationService.inspectConfirmationLink(
    orderNumber,
    token,
  )
  if (!result.ok) return jsonError(result.error)

  return NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}

const confirmBodySchema = z.object({
  token: z.string().min(10),
})

/**
 * POST /api/orders/confirm/[orderNumber]
 * Confirme atomiquement la commande (rate limit 10/h/commande, §12.4).
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const { orderNumber } = await params
  const container = getContainer()

  const limit = await container.rateLimiter.consume(`confirm:order:${orderNumber}`, 10, 3600)
  if (!limit.allowed) {
    return jsonError(
      domainError('RATE_LIMITED', 'Trop de tentatives de confirmation.', {
        retryAfterSec: limit.retryAfterSec,
      }),
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = confirmBodySchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('CONFIRMATION_INVALID', 'Jeton de confirmation invalide.'))
  }

  const result = await container.orderConfirmationService.confirmOrderByLink(
    orderNumber,
    parsed.data.token,
  )
  if (!result.ok) return jsonError(result.error)

  return NextResponse.json(
    {
      orderNumber: result.value.orderNumber,
      status: result.value.status,
      confirmedAt: result.value.confirmedAt,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
