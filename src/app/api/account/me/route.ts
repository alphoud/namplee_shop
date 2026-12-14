import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { extractClientIp, hashClientIp, jsonError, verifyMutationOrigin } from '../../_lib/http'

export const dynamic = 'force-dynamic'

const updateMeSchema = z.object({
  preferredLocale: z.enum(['fr', 'wo']).optional(),
  marketingEmailOptIn: z.boolean().optional(),
  marketingWhatsappOptIn: z.boolean().optional(),
})

export async function GET(request: NextRequest) {
  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)
  if (!session) {
    return jsonError(domainError('UNAUTHORIZED', 'Veuillez vous connecter.'))
  }

  const overview = await container.customerAccountService.getOverview(session)
  if (!overview.ok) return jsonError(overview.error)

  return NextResponse.json(overview.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function PATCH(request: NextRequest) {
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

  const parsed = updateMeSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Préférences invalides.'))
  }

  const updated = await container.customerAccountService.updatePreferences(session, {
    ...parsed.data,
    ipHash: hashClientIp(extractClientIp(request)),
  })
  if (!updated.ok) return jsonError(updated.error)

  return NextResponse.json(
    { profile: updated.value },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
