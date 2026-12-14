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

export class ManualPaymentProvider implements PaymentProvider {
  public readonly code = 'manual' as const

  public async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    return {
      kind: 'instructions',
      text: `Règlement manuel de ${input.amount.format()} pour la commande ${input.orderNumber}.`,
    }
  }

  public async verify(_providerReference: string): Promise<ProviderPaymentStatus> {
    return 'pending'
  }

  public async parseWebhook(_raw: RawHttpRequest): Promise<VerifiedWebhookEvent> {
    throw new Error('Le fournisseur de paiement manuel ne reçoit pas de webhooks.')
  }

  public async refund(_input: RefundInput): Promise<ProviderRefundResult> {
    return { status: 'succeeded' }
  }
}
