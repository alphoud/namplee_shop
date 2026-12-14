import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import type { ReviewStatus } from '@/modules/reviews'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

const moderateSchema = z.object({
  reviewId: z.string().refine(isUuid, 'Identifiant avis invalide'),
  status: z.enum(['published', 'rejected']),
  moderationNote: z.string().trim().max(300).nullable().optional(),
})

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager'])
  if (!auth.ok) return jsonError(auth.error)

  const rawStatus = request.nextUrl.searchParams.get('status')
  const status: ReviewStatus | undefined =
    rawStatus === 'pending' || rawStatus === 'published' || rawStatus === 'rejected'
      ? rawStatus
      : undefined

  const reviews = await getContainer().reviewService.listForModeration(status)
  return NextResponse.json(
    { reviews },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const auth = await requireAdminSession(request.headers, ['owner', 'manager'])
  if (!auth.ok) return jsonError(auth.error)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = moderateSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Action de modération invalide.'))
  }

  const res = await getContainer().reviewService.moderateReview({
    reviewId: parsed.data.reviewId,
    status: parsed.data.status,
    moderationNote: parsed.data.moderationNote ?? null,
    adminId: auth.value.id,
  })
  if (!res.ok) return jsonError(res.error)

  await recordAdminAudit({
    admin: auth.value,
    action: `review.${parsed.data.status}`,
    entityType: 'product_review',
    entityId: res.value.id,
    diff: { status: parsed.data.status, moderationNote: parsed.data.moderationNote ?? null },
  })

  return NextResponse.json({ review: res.value }, { status: 200 })
}
