import { NextResponse, type NextRequest } from 'next/server'
import { verifyWhatsAppWebhookSignature } from '@/adapters/notifications/whatsapp-cloud'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError } from '../../_lib/http'

export const dynamic = 'force-dynamic'

/**
 * Vérification du challenge webhook Meta WhatsApp Cloud API.
 */
export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get('hub.mode')
  const token = request.nextUrl.searchParams.get('hub.verify_token')
  const challenge = request.nextUrl.searchParams.get('hub.challenge')
  const expectedToken = getContainer().env.WHATSAPP_VERIFY_TOKEN

  if (mode === 'subscribe' && expectedToken && token === expectedToken && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }

  return jsonError(domainError('FORBIDDEN', 'Challenge WhatsApp invalide.'))
}

/**
 * Réception signée (X-Hub-Signature-256) des messages entrants WhatsApp Cloud API.
 * Traite les confirmations « CONFIRMER <code4> » ou « WAAW <orderNumber> ».
 */
export async function POST(request: NextRequest) {
  const container = getContainer()
  const appSecret = container.env.WHATSAPP_APP_SECRET
  if (!appSecret) {
    return jsonError(domainError('FORBIDDEN', 'WhatsApp Cloud API non configuré.'))
  }

  const rawBody = await request.text()
  const sigHeader = request.headers.get('x-hub-signature-256')
  if (!verifyWhatsAppWebhookSignature(rawBody, sigHeader, appSecret)) {
    return jsonError(domainError('FORBIDDEN', 'Signature WhatsApp invalide.'))
  }

  let body: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: Array<{
            from?: string
            text?: { body?: string }
            button?: { text?: string; payload?: string }
          }>
        }
      }>
    }>
  }

  try {
    body = JSON.parse(rawBody)
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Payload JSON invalide.'))
  }

  let confirmedCount = 0
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const msg of change.value?.messages ?? []) {
        const text = msg.text?.body ?? msg.button?.payload ?? msg.button?.text ?? ''
        const orderMatch = text.match(/\b([A-Z]{2,5}-\d{4}-\d{4,8})\b/i)
        const codeMatch = text.match(/\b(\d{4})\b/)
        if (orderMatch?.[1] && codeMatch?.[1]) {
          const order = await container.orderRepository.findByOrderNumber(orderMatch[1].toUpperCase())
          if (order && order.status === 'pending_confirmation') {
            const res = await container.orderConfirmationService.confirmByAdmin({
              orderId: order.id,
              expectedVersion: order.version,
              target: 'buyer',
              buyerMethod: 'whatsapp',
              verificationCode: codeMatch[1],
              adminId: 'whatsapp-webhook',
            })
            if (res.ok) confirmedCount += 1
          }
        }
      }
    }
  }

  return NextResponse.json(
    { ok: true, confirmedCount },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
