import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

const createPromoSchema = z.object({
  code: z.string().trim().min(3).max(24),
  label: z.string().trim().min(2).max(120),
  discountType: z.enum(['percentage_bps', 'fixed_xof']),
  discountValue: z.number().int().positive(),
  minSubtotalXof: z.number().int().min(0).default(0),
  maxDiscountXof: z.number().int().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(),
  perCustomerLimit: z.number().int().positive().default(1),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  active: z.boolean().default(true),
})

const togglePromoSchema = z.object({
  id: z.string().refine(isUuid, 'Identifiant promotion invalide'),
  active: z.boolean(),
})

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager'])
  if (!auth.ok) return jsonError(auth.error)

  const promotions = await getContainer().promotionService.listPromotions()
  return NextResponse.json(
    { promotions },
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

  const parsed = createPromoSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Promotion invalide.'),
    )
  }

  const res = await getContainer().promotionService.createPromotion({
    code: parsed.data.code,
    label: parsed.data.label,
    discountType: parsed.data.discountType,
    discountValue: parsed.data.discountValue,
    minSubtotalXof: parsed.data.minSubtotalXof,
    maxDiscountXof: parsed.data.maxDiscountXof ?? null,
    usageLimit: parsed.data.usageLimit ?? null,
    perCustomerLimit: parsed.data.perCustomerLimit,
    startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : null,
    endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
    active: parsed.data.active,
    adminId: auth.value.id,
  })
  if (!res.ok) return jsonError(res.error)

  await recordAdminAudit({
    admin: auth.value,
    action: 'promotion.create',
    entityType: 'promotion',
    entityId: res.value.id,
    diff: { code: res.value.code, discountType: res.value.discountType, discountValue: res.value.discountValue },
  })

  return NextResponse.json({ promotion: res.value }, { status: 201 })
}

export async function PATCH(request: NextRequest) {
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

  const parsed = togglePromoSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Paramètres invalides.'))
  }

  const res = await getContainer().promotionService.setPromotionActive(
    parsed.data.id,
    parsed.data.active,
  )
  if (!res.ok) return jsonError(res.error)

  await recordAdminAudit({
    admin: auth.value,
    action: 'promotion.toggle',
    entityType: 'promotion',
    entityId: res.value.id,
    diff: { active: res.value.active },
  })

  return NextResponse.json({ promotion: res.value }, { status: 200 })
}
