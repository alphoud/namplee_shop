import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import {
  attachChatSessionCookie,
  CART_COOKIE_NAME,
  CHAT_SESSION_COOKIE_NAME,
  extractClientIp,
  hashClientIp,
  hashToken,
  jsonError,
  verifyChatSessionCookie,
  verifyMutationOrigin,
} from '../../_lib/http'

export const dynamic = 'force-dynamic'

const openSessionSchema = z.object({
  turnstileToken: z.string().min(1).max(2048),
  locale: z.enum(['fr', 'wo']).optional(),
})

export async function GET(request: NextRequest) {
  const container = getContainer()
  const sessionId = verifyChatSessionCookie(request.cookies.get(CHAT_SESSION_COOKIE_NAME)?.value)
  const state = await container.assistantService.getConfigAndSession(sessionId)

  return NextResponse.json(state, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = openSessionSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Jeton de sécurité requis.'))
  }

  const container = getContainer()
  const clientIp = extractClientIp(request)
  const ipHash = hashClientIp(clientIp)
  const customerSession = await container.customerAuth.getSession(request.headers)
  const rawCartToken = request.cookies.get(CART_COOKIE_NAME)?.value
  const activeCart = customerSession
    ? await container.cartRepository.findActiveByCustomerUserId(customerSession.userId)
    : rawCartToken
      ? await container.cartRepository.findActiveByTokenHash(hashToken(rawCartToken))
      : null

  const opened = await container.assistantService.openSession({
    turnstileToken: parsed.data.turnstileToken,
    clientIp,
    ipHash,
    locale: parsed.data.locale ?? 'fr',
    customerUserId: customerSession?.userId ?? null,
    cartId: activeCart?.id ?? null,
  })

  if (!opened.ok) {
    return jsonError(opened.error)
  }

  const state = await container.assistantService.getConfigAndSession(opened.value.id)
  const response = NextResponse.json(state, {
    status: 201,
    headers: { 'Cache-Control': 'no-store' },
  })
  attachChatSessionCookie(response, opened.value.id)
  return response
}
