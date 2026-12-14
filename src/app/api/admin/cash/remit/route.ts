import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../../_lib/auth'

export const dynamic = 'force-dynamic'

const remitSchema = z.object({
  shipmentId: z.string().refine(isUuid, "Identifiant d'expédition invalide"),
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

  const parsed = remitSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Données invalides.'),
    )
  }

  const res = await getContainer().orderOperationsService.remitCourierCash(
    parsed.data.shipmentId,
    auth.value.id,
  )
  if (!res.ok) return jsonError(res.error)

  await recordAdminAudit({
    admin: auth.value,
    action: 'cash.remit',
    entityType: 'shipment',
    entityId: parsed.data.shipmentId,
    diff: { cashCollectedXof: res.value.cashCollectedXof },
  })

  return NextResponse.json({ shipment: res.value }, { status: 200 })
}
