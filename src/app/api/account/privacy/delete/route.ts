import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { appendSetCookieHeaders, jsonError, verifyMutationOrigin } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128),
  confirmation: z.string().trim().min(1).max(30),
})

export async function POST(request: NextRequest) {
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

  const parsed = deleteAccountSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError(
        'VALIDATION_ERROR',
        'Veuillez saisir votre mot de passe et la mention SUPPRIMER.',
      ),
    )
  }

  const result = await container.customerAccountService.deleteAndAnonymizeAccount(session, {
    password: parsed.data.password,
    confirmation: parsed.data.confirmation,
    requestHeaders: request.headers,
  })
  if (!result.ok) return jsonError(result.error)

  const response = NextResponse.json(
    { ok: true, anonymized: true },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
  appendSetCookieHeaders(response, result.value.setCookieHeaders)
  return response
}
