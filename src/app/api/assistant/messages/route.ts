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

const sendMessageSchema = z.object({
  message: z.string().trim().min(1).max(500),
  turnstileToken: z.string().min(1).max(2048).optional(),
  locale: z.enum(['fr', 'wo']).optional(),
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

  const parsed = sendMessageSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Message invalide (1 à 500 caractères).',
      ),
    )
  }

  const container = getContainer()
  const clientIp = extractClientIp(request)
  const ipHash = hashClientIp(clientIp)
  const customerSession = await container.customerAuth.getSession(request.headers)
  const rawCartToken = request.cookies.get(CART_COOKIE_NAME)?.value
  const cartTokenHash = rawCartToken ? hashToken(rawCartToken) : null

  let sessionId = verifyChatSessionCookie(request.cookies.get(CHAT_SESSION_COOKIE_NAME)?.value)
  let newlyOpenedSessionId: string | null = null

  if (!sessionId) {
    if (!parsed.data.turnstileToken) {
      return jsonError(
        domainError(
          'UNAUTHORIZED',
          'Session de discussion absente. Veuillez ouvrir la fenêtre de discussion.',
        ),
      )
    }

    const opened = await container.assistantService.openSession({
      turnstileToken: parsed.data.turnstileToken,
      clientIp,
      ipHash,
      locale: parsed.data.locale ?? 'fr',
      customerUserId: customerSession?.userId ?? null,
    })
    if (!opened.ok) {
      return jsonError(opened.error)
    }
    sessionId = opened.value.id
    newlyOpenedSessionId = opened.value.id
  }

  const turnRes = await container.assistantService.handleUserMessage({
    sessionId,
    message: parsed.data.message,
    ipHash,
    locale: parsed.data.locale ?? 'fr',
    customerUserId: customerSession?.userId ?? null,
    cartTokenHash,
  })

  if (!turnRes.ok) {
    return jsonError(turnRes.error)
  }

  const response = NextResponse.json(turnRes.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
  if (newlyOpenedSessionId) {
    attachChatSessionCookie(response, newlyOpenedSessionId)
  }
  return response
}
