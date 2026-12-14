import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import type { PaymentProviderKind } from '@/modules/payments'
import { domainError } from '@/modules/shared'
import { jsonError } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

const ALLOWED_PROVIDERS: ReadonlySet<string> = new Set([
  'wave',
  'orange_money',
  'paydunya',
  'cinetpay',
])

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params
  if (!ALLOWED_PROVIDERS.has(provider)) {
    return jsonError(domainError('NOT_FOUND', 'Fournisseur de webhook inconnu.'))
  }

  const rawBody = await request.text()
  const headersObj: Record<string, string | undefined> = {}
  request.headers.forEach((value, key) => {
    headersObj[key.toLowerCase()] = value
  })

  const container = getContainer()
  const result = await container.onlinePaymentService.processWebhook(
    provider as PaymentProviderKind,
    {
      headers: headersObj,
      rawBody,
    },
  )

  if (!result.ok) {
    return jsonError(result.error)
  }

  return NextResponse.json(result.value, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}
