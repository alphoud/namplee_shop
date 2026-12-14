import type { Money } from '@/modules/shared'

export type PaymentProviderKind = 'manual' | 'wave' | 'orange_money' | 'paydunya' | 'cinetpay'

export interface InitiatePaymentInput {
  readonly orderId: string
  readonly orderNumber: string
  readonly amount: Money
  readonly idempotencyKey: string
  readonly returnUrl: string
  readonly cancelUrl: string
  readonly payerPhoneE164?: string
}

export type InitiatePaymentResult =
  | { readonly kind: 'instructions'; readonly text: string }
  | { readonly kind: 'redirect'; readonly url: string; readonly providerReference: string }

export type ProviderPaymentStatus = 'pending' | 'succeeded' | 'failed' | 'cancelled'

export interface RawHttpRequest {
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly rawBody: string
}

export interface VerifiedWebhookEvent {
  readonly providerEventId: string
  readonly providerReference: string
  readonly status: ProviderPaymentStatus
  readonly amountXof: number
  readonly payload: Record<string, unknown>
}

export interface RefundInput {
  readonly providerReference: string
  readonly amount: Money
  readonly reason: string
  readonly idempotencyKey: string
}

export interface ProviderRefundResult {
  readonly status: 'pending' | 'succeeded' | 'failed'
  readonly providerReference?: string
}

export interface PaymentProvider {
  readonly code: PaymentProviderKind
  initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult>
  verify(providerReference: string): Promise<ProviderPaymentStatus>
  parseWebhook(raw: RawHttpRequest): Promise<VerifiedWebhookEvent>
  refund(input: RefundInput): Promise<ProviderRefundResult>
}
