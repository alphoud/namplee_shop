import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

const updateRecipientSchema = z.object({
  label: z.string().trim().min(2).max(60),
  recipientName: z.string().trim().min(2).max(120),
  recipientPhone: z.string().trim().min(6).max(30),
  zoneId: z.string().min(1),
  commune: z.string().trim().min(1).max(120),
  neighborhood: z.string().trim().min(2).max(120),
  landmark: z.string().trim().min(2).max(240),
  addressLine: z.string().trim().max(240).nullable().optional(),
  instructions: z.string().trim().max(500).nullable().optional(),
  isDefault: z.boolean().optional(),
})

export async function PATCH(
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

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = updateRecipientSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Données invalides.'),
    )
  }

  const { id } = await context.params
  const result = await container.customerAccountService.upsertSavedRecipient(session, {
    ...parsed.data,
    id,
  })
  if (!result.ok) return jsonError(result.error)

  return NextResponse.json(
    { recipient: result.value },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}

export async function DELETE(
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

  const { id } = await context.params
  const result = await container.customerAccountService.deleteSavedRecipient(session, id)
  if (!result.ok) return jsonError(result.error)

  return NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
