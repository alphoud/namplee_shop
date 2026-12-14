import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import type { PaymentProviderKind } from '@/modules/payments'
import { domainError } from '@/modules/shared'
import {
  jsonError,
  ORDER_RECEIPT_COOKIE_NAME,
  verifyMutationOrigin,
  verifyOrderReceiptCookie,
} from '../../_lib/http'

export const dynamic = 'force-dynamic'

const initiateSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  provider: z.enum(['wave', 'orange_money', 'paydunya', 'cinetpay', 'manual']),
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

  const parsed = initiateSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Paramètres de paiement invalides.'))
  }

  const container = getContainer()
  const receipt = verifyOrderReceiptCookie(
    request.cookies.get(ORDER_RECEIPT_COOKIE_NAME)?.value,
    parsed.data.orderNumber,
  )
  const customerSession = await container.customerAuth.getSession(request.headers)

  if (!receipt) {
    if (!customerSession) {
      return jsonError(domainError('FORBIDDEN', 'Accès non autorisé à cette commande.'))
    }
    const order = await container.paymentRepository.findOrderByNumberOrId(parsed.data.orderNumber)
    if (!order || order.customerUserId !== customerSession.userId) {
      return jsonError(domainError('FORBIDDEN', 'Accès non autorisé à cette commande.'))
    }
  }

  const baseUrl = container.env.APP_BASE_URL.replace(/\/+$/, '')
  const orderEncoded = encodeURIComponent(parsed.data.orderNumber)
  const result = await container.onlinePaymentService.initiatePayment({
    orderNumberOrId: parsed.data.orderNumber,
    provider: parsed.data.provider as PaymentProviderKind,
    returnUrl: `${baseUrl}/commande/merci/${orderEncoded}?paiement=ok`,
    cancelUrl: `${baseUrl}/commande/merci/${orderEncoded}?paiement=annule`,
  })

  if (!result.ok) {
    return jsonError(result.error)
  }

  return NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
