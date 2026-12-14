import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { getEnv } from '@/config/env'
import { domainError, type DomainError } from '@/modules/shared'

export const CART_COOKIE_NAME = 'namplee_cart'
export const ORDER_RECEIPT_COOKIE_NAME = 'namplee_order_receipt'
export const CHAT_SESSION_COOKIE_NAME = 'namplee_chat_session'

export interface SignedOrderReceiptPayload {
  readonly orderNumber: string
  readonly totalFormatted: string
  readonly confirmationCode?: string
  readonly confirmationToken?: string
  readonly whatsappConfirmationUrl?: string
  readonly isForSomeoneElse: boolean
  readonly recipientFirstName: string
  readonly buyerFirstName: string
  readonly buyerName?: string
  readonly buyerPhoneE164?: string
  readonly buyerEmail?: string | null
  readonly confirmationExpiresAt: string
}

function signReceipt(payloadB64: string): string {
  return createHmac('sha256', getEnv().PAYLOAD_SECRET).update(payloadB64).digest('base64url')
}

export function attachOrderReceiptCookie(
  response: NextResponse,
  payload: SignedOrderReceiptPayload,
): void {
  const isProdLike = getEnv().APP_ENV !== 'local'
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = signReceipt(b64)
  response.cookies.set(ORDER_RECEIPT_COOKIE_NAME, `${b64}.${sig}`, {
    httpOnly: true,
    secure: isProdLike,
    sameSite: 'lax',
    path: '/',
    maxAge: 24 * 60 * 60,
  })
}

export function verifyOrderReceiptCookieAny(
  rawValue: string | undefined,
): SignedOrderReceiptPayload | null {
  if (!rawValue) return null
  const dot = rawValue.indexOf('.')
  if (dot <= 0) return null
  const b64 = rawValue.slice(0, dot)
  const sig = rawValue.slice(dot + 1)
  const expectedSig = signReceipt(b64)
  const actualBuf = Buffer.from(sig, 'utf8')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null
  }
  try {
    return JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as SignedOrderReceiptPayload
  } catch {
    return null
  }
}

export function verifyOrderReceiptCookie(
  rawValue: string | undefined,
  expectedOrderNumber: string,
): SignedOrderReceiptPayload | null {
  const parsed = verifyOrderReceiptCookieAny(rawValue)
  if (!parsed || parsed.orderNumber !== expectedOrderNumber) return null
  return parsed
}

export function extractClientIp(request: NextRequest): string {
  const cfIp = request.headers.get('cf-connecting-ip')
  if (cfIp) return cfIp.trim()
  const xff = request.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0]?.trim() || '127.0.0.1'
  return '127.0.0.1'
}

export function hashClientIp(ip: string): string {
  return createHash('sha256')
    .update(`${getEnv().IP_HASH_SALT}:${ip}`)
    .digest('hex')
}

export function appendSetCookieHeaders(
  response: NextResponse,
  setCookieHeaders: ReadonlyArray<string>,
): void {
  for (const cookie of setCookieHeaders) {
    response.headers.append('Set-Cookie', cookie)
  }
}

export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex')
}

export function generateCartToken(): string {
  return randomBytes(32).toString('base64url')
}

export function jsonError(error: DomainError): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    },
    {
      status: error.httpStatus,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}

/**
 * Contrôle CSRF par en-tête Origin sur les mutations (§12.3).
 */
export function verifyMutationOrigin(request: NextRequest): DomainError | null {
  const origin = request.headers.get('origin')
  if (!origin) {
    return null
  }
  const expectedOrigin = new URL(getEnv().APP_BASE_URL).origin
  const requestHostOrigin = request.nextUrl.origin
  if (origin !== expectedOrigin && origin !== requestHostOrigin) {
    return domainError('FORBIDDEN', 'Origine de requête non autorisée.')
  }
  return null
}

export function attachCartCookie(response: NextResponse, rawToken: string): void {
  const isProdLike = getEnv().APP_ENV !== 'local'
  response.cookies.set(CART_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isProdLike,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  })
}

export function attachChatSessionCookie(response: NextResponse, sessionId: string): void {
  const isProdLike = getEnv().APP_ENV !== 'local'
  const sig = signReceipt(`chat:${sessionId}`)
  response.cookies.set(CHAT_SESSION_COOKIE_NAME, `${sessionId}.${sig}`, {
    httpOnly: true,
    secure: isProdLike,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  })
}

export function verifyChatSessionCookie(rawValue: string | undefined): string | null {
  if (!rawValue) return null
  const dot = rawValue.indexOf('.')
  if (dot <= 0) return null
  const sessionId = rawValue.slice(0, dot)
  const sig = rawValue.slice(dot + 1)
  const expectedSig = signReceipt(`chat:${sessionId}`)
  const actualBuf = Buffer.from(sig, 'utf8')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return null
  }
  return sessionId
}
