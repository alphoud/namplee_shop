import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import {
  appendSetCookieHeaders,
  CART_COOKIE_NAME,
  extractClientIp,
  hashClientIp,
  hashToken,
  jsonError,
  verifyMutationOrigin,
} from '../../_lib/http'

export const dynamic = 'force-dynamic'

const loginSchema = z.object({
  phone: z.string().trim().min(4).max(30),
  password: z.string().min(1).max(128),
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

  const parsed = loginSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Téléphone et mot de passe requis.'))
  }

  const container = getContainer()
  const rawCartToken = request.cookies.get(CART_COOKIE_NAME)?.value
  const result = await container.customerAccountService.login({
    phone: parsed.data.phone,
    password: parsed.data.password,
    locale: 'fr',
    guestCartTokenHash: rawCartToken ? hashToken(rawCartToken) : null,
    clientIpKey: hashClientIp(extractClientIp(request)),
    requestHeaders: request.headers,
  })

  if (!result.ok) {
    return jsonError(result.error)
  }

  const response = NextResponse.json(
    {
      user: {
        id: result.value.session.userId,
        name: result.value.session.name,
        phoneE164: result.value.session.phoneE164,
        email: result.value.session.email,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )

  appendSetCookieHeaders(response, result.value.setCookieHeaders)
  return response
}
