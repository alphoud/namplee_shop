import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../_lib/http'

export const dynamic = 'force-dynamic'

const submitReviewSchema = z.object({
  orderId: z.string().refine(isUuid, 'Identifiant commande invalide').optional(),
  orderNumber: z.string().trim().min(4).max(40).optional(),
  buyerPhone: z.string().trim().min(6).max(30).optional(),
  productId: z.string().refine(isUuid, 'Identifiant produit invalide'),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).nullable().optional(),
  comment: z.string().trim().min(10).max(800),
})

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = submitReviewSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Avis invalide.'),
    )
  }

  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)

  const res = await container.reviewService.submitVerifiedReview({
    orderId: parsed.data.orderId ?? null,
    orderNumber: parsed.data.orderNumber ?? null,
    buyerPhone: parsed.data.buyerPhone ?? null,
    customerUserId: session?.userId ?? null,
    productId: parsed.data.productId,
    rating: parsed.data.rating,
    title: parsed.data.title ?? null,
    comment: parsed.data.comment,
  })

  if (!res.ok) return jsonError(res.error)

  return NextResponse.json(
    { review: res.value },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  )
}
