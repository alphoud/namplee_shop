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
  ORDER_RECEIPT_COOKIE_NAME,
  verifyMutationOrigin,
  verifyOrderReceiptCookieAny,
} from '../../_lib/http'

export const dynamic = 'force-dynamic'

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(30),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  password: z.string().min(1).max(128),
  marketingEmailOptIn: z.boolean().optional(),
  marketingWhatsappOptIn: z.boolean().optional(),
  linkOrderNumber: z.string().trim().min(3).max(40).optional(),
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

  const parsed = registerSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Données invalides.'),
    )
  }

  const container = getContainer()
  const rawCartToken = request.cookies.get(CART_COOKIE_NAME)?.value
  const receiptCookie = verifyOrderReceiptCookieAny(
    request.cookies.get(ORDER_RECEIPT_COOKIE_NAME)?.value,
  )

  // Le rattachement de commande post-achat n'est autorisé que si le cookie signé correspond
  let verifiedLinkOrderNumber: string | null = null
  if (parsed.data.linkOrderNumber && receiptCookie?.orderNumber === parsed.data.linkOrderNumber) {
    verifiedLinkOrderNumber = receiptCookie.orderNumber
  } else if (!parsed.data.linkOrderNumber && receiptCookie?.orderNumber) {
    verifiedLinkOrderNumber = receiptCookie.orderNumber
  }

  const ipHash = hashClientIp(extractClientIp(request))
  const result = await container.customerAccountService.register({
    name: parsed.data.name,
    phone: parsed.data.phone,
    email: parsed.data.email ? parsed.data.email : null,
    password: parsed.data.password,
    locale: 'fr',
    marketingEmailOptIn: parsed.data.marketingEmailOptIn,
    marketingWhatsappOptIn: parsed.data.marketingWhatsappOptIn,
    guestCartTokenHash: rawCartToken ? hashToken(rawCartToken) : null,
    linkOrderNumber: verifiedLinkOrderNumber,
    ipHash,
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
      profile: result.value.profile,
      linkedOrder: result.value.linkedOrder,
    },
    {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    },
  )

  appendSetCookieHeaders(response, result.value.setCookieHeaders)
  return response
}
