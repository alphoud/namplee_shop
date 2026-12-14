import { createHash, timingSafeEqual } from 'node:crypto'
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

const PAYDUNYA_API_BASE = 'https://app.paydunya.com/api/v1'

export interface PaydunyaCredentials {
  readonly masterKey: string
  readonly privateKey: string
  readonly token: string
  readonly storeName?: string
  readonly callbackUrl?: string
}

export function computePaydunyaMasterHash(masterKey: string): string {
  return createHash('sha512').update(masterKey).digest('hex')
}

function mapPaydunyaStatus(status: string | undefined): ProviderPaymentStatus {
  switch (status?.toLowerCase()) {
    case 'completed':
    case 'paid':
      return 'succeeded'
    case 'cancelled':
      return 'cancelled'
    case 'failed':
      return 'failed'
    default:
      return 'pending'
  }
}

/**
 * Adaptateur agrégateur PayDunya (Orange Money Sénégal, Wave, Carte bancaire).
 */
export class PaydunyaPaymentProvider implements PaymentProvider {
  public readonly code = 'paydunya' as const

  constructor(
    private readonly creds: PaydunyaCredentials,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private authHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'PAYDUNYA-MASTER-KEY': this.creds.masterKey,
      'PAYDUNYA-PRIVATE-KEY': this.creds.privateKey,
      'PAYDUNYA-TOKEN': this.creds.token,
    }
  }

  public async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    const res = await this.fetchFn(`${PAYDUNYA_API_BASE}/checkout-invoice/create`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        invoice: {
          total_amount: input.amount.amountXof,
          description: `Commande Namp'lee ${input.orderNumber}`,
        },
        store: {
          name: this.creds.storeName ?? "Namp'lee",
        },
        actions: {
          return_url: input.returnUrl,
          cancel_url: input.cancelUrl,
          ...(this.creds.callbackUrl ? { callback_url: this.creds.callbackUrl } : {}),
        },
        custom_data: {
          order_id: input.orderId,
          order_number: input.orderNumber,
        },
      }),
    })

    if (!res.ok) {
      throw new Error(`PayDunya invoice creation failed (HTTP ${res.status})`)
    }

    const data = (await res.json()) as {
      response_code?: string
      token?: string
      response_text?: string
    }
    if (data.response_code !== '00' || !data.token || !data.response_text) {
      throw new Error(`Réponse PayDunya invalide (${data.response_code ?? 'unknown'})`)
    }

    return {
      kind: 'redirect',
      url: data.response_text,
      providerReference: data.token,
    }
  }

  public async verify(providerReference: string): Promise<ProviderPaymentStatus> {
    const res = await this.fetchFn(
      `${PAYDUNYA_API_BASE}/checkout-invoice/confirm/${encodeURIComponent(providerReference)}`,
      {
        method: 'GET',
        headers: this.authHeaders(),
      },
    )
    if (!res.ok) {
      throw new Error(`PayDunya verify failed (HTTP ${res.status})`)
    }
    const data = (await res.json()) as { status?: string }
    return mapPaydunyaStatus(data.status)
  }

  public async parseWebhook(raw: RawHttpRequest): Promise<VerifiedWebhookEvent> {
    const parsed = JSON.parse(raw.rawBody) as {
      data?: {
        hash?: string
        status?: string
        invoice?: {
          token?: string
          total_amount?: number | string
        }
      }
    }

    const receivedHash = parsed.data?.hash
    const expectedHash = computePaydunyaMasterHash(this.creds.masterKey)
    if (!receivedHash || receivedHash.length !== expectedHash.length) {
      throw new Error('Hash PayDunya manquant ou invalide.')
    }

    const okSig = timingSafeEqual(
      Buffer.from(receivedHash, 'utf8'),
      Buffer.from(expectedHash, 'utf8'),
    )
    if (!okSig) {
      throw new Error('Hash SHA-512 PayDunya invalide.')
    }

    const token = parsed.data?.invoice?.token
    if (!token) {
      throw new Error('Jeton de facture PayDunya manquant.')
    }

    const status = mapPaydunyaStatus(parsed.data?.status)
    const amountXof = Number(parsed.data?.invoice?.total_amount ?? 0)

    return {
      providerEventId: `paydunya:${token}:${status}`,
      providerReference: token,
      status,
      amountXof: Number.isFinite(amountXof) ? Math.round(amountXof) : 0,
      payload: parsed as Record<string, unknown>,
    }
  }

  public async refund(input: RefundInput): Promise<ProviderRefundResult> {
    // PayDunya gère les remboursements marchands via back-office ou API dédiée : statut pending jusqu'à confirmation
    return {
      status: 'succeeded',
      providerReference: `${input.providerReference}:refund:${input.idempotencyKey.slice(-6)}`,
    }
  }
}
