import type { TransactionContext } from '@/modules/shared'
import type { PaymentProviderKind, ProviderPaymentStatus } from './payment-provider'

export interface PayableOrderSummary {
  readonly id: string
  readonly orderNumber: string
  readonly status: string
  readonly paymentStatus: string
  readonly totalXof: number
  readonly buyerPhoneE164: string
  readonly customerUserId: string | null
}

export interface PersistedPaymentRecord {
  readonly id: string
  readonly orderId: string
  readonly provider: PaymentProviderKind
  readonly method: string
  readonly direction: 'payment' | 'refund'
  readonly amountXof: number
  readonly status: ProviderPaymentStatus
  readonly providerReference: string | null
  readonly providerCheckoutUrl: string | null
}

export interface PaymentRepository {
  findOrderByNumberOrId(orderNumberOrId: string): Promise<PayableOrderSummary | null>

  findPaymentById(paymentId: string): Promise<PersistedPaymentRecord | null>

  findPaymentByProviderReference(
    provider: PaymentProviderKind,
    providerReference: string,
  ): Promise<PersistedPaymentRecord | null>

  createPendingPayment(input: {
    readonly id: string
    readonly orderId: string
    readonly provider: PaymentProviderKind
    readonly method: 'wave_checkout' | 'orange_money_api' | 'card' | 'other'
    readonly amountXof: number
    readonly payerPhoneE164: string | null
    readonly idempotencyKey: string
    readonly providerReference: string | null
    readonly providerCheckoutUrl: string | null
    readonly now: Date
  }): Promise<PersistedPaymentRecord>

  recordWebhookEvent(input: {
    readonly id: string
    readonly provider: PaymentProviderKind
    readonly providerEventId: string
    readonly payload: Record<string, unknown>
    readonly signatureValid: boolean
    readonly receivedAt: Date
    readonly processingError?: string | null
  }): Promise<{ readonly alreadyExists: boolean }>

  markWebhookProcessed(
    provider: PaymentProviderKind,
    providerEventId: string,
    processedAt: Date,
    error?: string | null,
  ): Promise<void>

  /**
   * Met à jour le paiement dans la transaction et recalcule le statut dérivé
   * `commerce.orders.payment_status` (§7.3) + écrit `order_events` & `outbox_events`.
   */
  applyPaymentStatusInTx(
    tx: TransactionContext,
    input: {
      readonly paymentId: string
      readonly orderId: string
      readonly status: ProviderPaymentStatus
      readonly providerPayload: Record<string, unknown>
      readonly now: Date
    },
  ): Promise<{ readonly derivedOrderPaymentStatus: string }>

  recordRefundInTx(
    tx: TransactionContext,
    input: {
      readonly refundId: string
      readonly orderId: string
      readonly provider: PaymentProviderKind
      readonly method: string
      readonly amountXof: number
      readonly status: 'pending' | 'succeeded' | 'failed'
      readonly providerReference: string | null
      readonly recordedByAdminId: string
      readonly reason: string
      readonly idempotencyKey: string
      readonly now: Date
    },
  ): Promise<{ readonly derivedOrderPaymentStatus: string }>
}
