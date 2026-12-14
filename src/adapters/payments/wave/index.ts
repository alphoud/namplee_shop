import { createHmac, timingSafeEqual } from 'node:crypto'
import type {
  InitiatePaymentInput,
  InitiatePaymentResult,
  PaymentProvider,
  ProviderPaymentStatus,
  ProviderRefundResult,
  RawHttpRequest,
  RefundInput,
  VerifiedWebhookEvent,
} from '@/modules/payments'

const WAVE_API_BASE = 'https://api.wave.com'
const REPLAY_TOLERANCE_SEC = 300

export function computeWaveSignatureHeader(
  rawBody: string,
  webhookSecret: string,
  timestampSec = Math.floor(Date.now() / 1000),
): string {
  const sig = createHmac('sha256', webhookSecret)
    .update(`${timestampSec}${rawBody}`)
    .digest('hex')
  return `t=${timestampSec},v1=${sig}`
}

function parseWaveSignatureHeader(header: string): { timestamp: number; signatures: string[] } | null {
  const parts = header.split(',').map((p) => p.trim())
  let timestamp = 0
  const signatures: string[] = []
  for (const part of parts) {
    const [k, v] = part.split('=')
    if (k === 't' && v) {
      timestamp = Number(v)
    } else if (k === 'v1' && v) {
      signatures.push(v)
    }
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || signatures.length === 0) {
    return null
  }
  return { timestamp, signatures }
}

function mapWaveStatus(status: string | undefined): ProviderPaymentStatus {
  switch (status) {
    case 'complete':
    case 'succeeded':
      return 'succeeded'
    case 'expired':
    case 'cancelled':
      return 'cancelled'
    case 'failed':
      return 'failed'
    default:
      return 'pending'
  }
}

export class WavePaymentProvider implements PaymentProvider {
  public readonly code = 'wave' as const

  constructor(
    private readonly apiKey: string,
    private readonly webhookSecret: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly nowSecFn: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  public async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const res = await this.fetchFn(`${WAVE_API_BASE}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: JSON.stringify({
        amount: String(input.amount.amountXof),
        currency: 'XOF',
        client_reference: input.orderNumber,
        success_url: input.returnUrl,
        error_url: input.cancelUrl,
      }),
    })

    if (!res.ok) {
      throw new Error(`Wave checkout initiation failed (HTTP ${res.status})`)
    }

    const data = (await res.json()) as { id?: string; wave_launch_url?: string }
    if (!data.id || !data.wave_launch_url) {
      throw new Error('Réponse Wave Checkout incomplète.')
    }

    return {
      kind: 'redirect',
      url: data.wave_launch_url,
      providerReference: data.id,
    }
  }

  public async verify(providerReference: string): Promise<ProviderPaymentStatus> {
    const res = await this.fetchFn(
      `${WAVE_API_BASE}/v1/checkout/sessions/${encodeURIComponent(providerReference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      },
    )
    if (!res.ok) {
      throw new Error(`Wave session verify failed (HTTP ${res.status})`)
    }
    const data = (await res.json()) as { payment_status?: string; checkout_status?: string }
    return mapWaveStatus(data.payment_status ?? data.checkout_status)
  }

  public async parseWebhook(raw: RawHttpRequest): Promise<VerifiedWebhookEvent> {
    const sigHeader =
      raw.headers['wave-signature'] ??
      raw.headers['Wave-Signature'] ??
      raw.headers['WAVE-SIGNATURE']
    if (!sigHeader) {
      throw new Error('En-tête Wave-Signature manquant.')
    }

    const parsedSig = parseWaveSignatureHeader(sigHeader)
    if (!parsedSig) {
      throw new Error('Format Wave-Signature invalide.')
    }

    const ageSec = Math.abs(this.nowSecFn() - parsedSig.timestamp)
    if (ageSec > REPLAY_TOLERANCE_SEC) {
      throw new Error('Horodatage Wave-Signature expiré (protection anti-rejeu).')
    }

    const expectedHex = createHmac('sha256', this.webhookSecret)
      .update(`${parsedSig.timestamp}${raw.rawBody}`)
      .digest('hex')
    const expectedBuf = Buffer.from(expectedHex, 'hex')

    const valid = parsedSig.signatures.some((candidate) => {
      if (candidate.length !== expectedHex.length) return false
      try {
        const candidateBuf = Buffer.from(candidate, 'hex')
        return candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)
      } catch {
        return false
      }
    })

    if (!valid) {
      throw new Error('Signature HMAC Wave invalide.')
    }

    const body = JSON.parse(raw.rawBody) as {
      id?: string
      type?: string
      data?: {
        id?: string
        amount?: string | number
        payment_status?: string
        checkout_status?: string
      }
    }

    const eventId = body.id
    const providerRef = body.data?.id
    if (!eventId || !providerRef) {
      throw new Error('Payload webhook Wave incomplet.')
    }

    const amountXof = Number(body.data?.amount ?? 0)
    const rawStatus =
      body.type === 'checkout.session.completed'
        ? 'succeeded'
        : body.type === 'checkout.session.expired'
          ? 'cancelled'
          : (body.data?.payment_status ?? body.data?.checkout_status)

    return {
      providerEventId: eventId,
      providerReference: providerRef,
      status: mapWaveStatus(rawStatus),
      amountXof: Number.isFinite(amountXof) ? Math.round(amountXof) : 0,
      payload: body as Record<string, unknown>,
    }
  }

  public async refund(input: RefundInput): Promise<ProviderRefundResult> {
    const res = await this.fetchFn(
      `${WAVE_API_BASE}/v1/checkout/sessions/${encodeURIComponent(input.providerReference)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify({
          amount: String(input.amount.amountXof),
          reason: input.reason,
        }),
      },
    )

    if (!res.ok) {
      return { status: 'failed' }
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string }
    return {
      status: 'succeeded',
      providerReference: data.id ?? `${input.providerReference}:refund`,
    }
  }
}
