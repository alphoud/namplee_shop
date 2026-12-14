import {
  domainError,
  err,
  Money,
  ok,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Result,
  type UnitOfWork,
} from '@/modules/shared'
import type {
  InitiatePaymentResult,
  PaymentProvider,
  PaymentProviderKind,
  RawHttpRequest,
} from '../ports/payment-provider'
import type { PaymentRepository } from '../ports/payment-repository'

function mapProviderToMethod(
  provider: PaymentProviderKind,
): 'wave_checkout' | 'orange_money_api' | 'card' | 'other' {
  switch (provider) {
    case 'wave':
      return 'wave_checkout'
    case 'orange_money':
      return 'orange_money_api'
    case 'paydunya':
    case 'cinetpay':
      return 'card'
    default:
      return 'other'
  }
}

export interface InitiateOnlinePaymentOutcome {
  readonly paymentId: string
  readonly provider: PaymentProviderKind
  readonly result: InitiatePaymentResult
}

export interface ProcessWebhookOutcome {
  readonly deduplicated: boolean
  readonly orderId: string | null
  readonly derivedOrderPaymentStatus: string | null
}

export class OnlinePaymentService {
  constructor(
    private readonly providers: ReadonlyMap<string, PaymentProvider>,
    private readonly repository: PaymentRepository,
    private readonly uow: UnitOfWork,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  public async initiatePayment(input: {
    readonly orderNumberOrId: string
    readonly provider: PaymentProviderKind
    readonly returnUrl: string
    readonly cancelUrl: string
    readonly idempotencyKey?: string
  }): Promise<Result<InitiateOnlinePaymentOutcome, DomainError>> {
    const provider = this.providers.get(input.provider)
    if (!provider) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          `Fournisseur de paiement non activé : ${input.provider}.`,
        ),
      )
    }

    const order = await this.repository.findOrderByNumberOrId(input.orderNumberOrId)
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    if (order.status === 'cancelled' || order.status === 'returned') {
      return err(
        domainError('INVALID_TRANSITION', 'Impossible de payer une commande annulée ou retournée.'),
      )
    }

    if (order.paymentStatus === 'paid') {
      return err(domainError('CONFLICT', 'Cette commande est déjà intégralement payée.'))
    }

    const idempotencyKey = input.idempotencyKey ?? this.ids.uuidv7()
    const initiated = await provider.initiate({
      orderId: order.id,
      orderNumber: order.orderNumber,
      amount: Money.of(order.totalXof),
      idempotencyKey,
      returnUrl: input.returnUrl,
      cancelUrl: input.cancelUrl,
      payerPhoneE164: order.buyerPhoneE164,
    })

    const paymentId = this.ids.uuidv7()
    const now = this.clock.now()
    await this.repository.createPendingPayment({
      id: paymentId,
      orderId: order.id,
      provider: input.provider,
      method: mapProviderToMethod(input.provider),
      amountXof: order.totalXof,
      payerPhoneE164: order.buyerPhoneE164,
      idempotencyKey,
      providerReference: initiated.kind === 'redirect' ? initiated.providerReference : null,
      providerCheckoutUrl: initiated.kind === 'redirect' ? initiated.url : null,
      now,
    })

    return ok({
      paymentId,
      provider: input.provider,
      result: initiated,
    })
  }

  public async processWebhook(
    providerCode: PaymentProviderKind,
    raw: RawHttpRequest,
  ): Promise<Result<ProcessWebhookOutcome, DomainError>> {
    const provider = this.providers.get(providerCode)
    if (!provider) {
      return err(domainError('NOT_FOUND', `Fournisseur inconnu ou inactif : ${providerCode}.`))
    }

    const now = this.clock.now()
    let verifiedEvent
    try {
      verifiedEvent = await provider.parseWebhook(raw)
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Signature webhook invalide'
      await this.repository
        .recordWebhookEvent({
          id: this.ids.uuidv7(),
          provider: providerCode,
          providerEventId: `invalid_${this.ids.uuidv7()}`,
          payload: { rawLength: raw.rawBody.length },
          signatureValid: false,
          receivedAt: now,
          processingError: errMsg,
        })
        .catch(() => undefined)
      return err(domainError('FORBIDDEN', 'Signature webhook invalide.'))
    }

    const recorded = await this.repository.recordWebhookEvent({
      id: this.ids.uuidv7(),
      provider: providerCode,
      providerEventId: verifiedEvent.providerEventId,
      payload: verifiedEvent.payload,
      signatureValid: true,
      receivedAt: now,
    })

    if (recorded.alreadyExists) {
      return ok({
        deduplicated: true,
        orderId: null,
        derivedOrderPaymentStatus: null,
      })
    }

    const payment = await this.repository.findPaymentByProviderReference(
      providerCode,
      verifiedEvent.providerReference,
    )
    if (!payment) {
      await this.repository.markWebhookProcessed(
        providerCode,
        verifiedEvent.providerEventId,
        this.clock.now(),
        `PAYMENT_NOT_FOUND:${verifiedEvent.providerReference}`,
      )
      return err(domainError('NOT_FOUND', 'Paiement correspondant introuvable.'))
    }

    if (verifiedEvent.amountXof > 0 && verifiedEvent.amountXof !== payment.amountXof) {
      await this.repository.markWebhookProcessed(
        providerCode,
        verifiedEvent.providerEventId,
        this.clock.now(),
        `AMOUNT_MISMATCH:expected=${payment.amountXof},got=${verifiedEvent.amountXof}`,
      )
      return err(
        domainError('VALIDATION_ERROR', 'Montant du webhook incohérent avec le paiement attendu.'),
      )
    }

    const applied = await this.uow.run(async (tx) =>
      this.repository.applyPaymentStatusInTx(tx, {
        paymentId: payment.id,
        orderId: payment.orderId,
        status: verifiedEvent.status,
        providerPayload: verifiedEvent.payload,
        now: this.clock.now(),
      }),
    )

    await this.repository.markWebhookProcessed(
      providerCode,
      verifiedEvent.providerEventId,
      this.clock.now(),
      null,
    )

    return ok({
      deduplicated: false,
      orderId: payment.orderId,
      derivedOrderPaymentStatus: applied.derivedOrderPaymentStatus,
    })
  }

  public async refundPayment(input: {
    readonly paymentId: string
    readonly amountXof: number
    readonly reason: string
    readonly adminId: string
  }): Promise<Result<{ readonly derivedOrderPaymentStatus: string }, DomainError>> {
    if (!Number.isSafeInteger(input.amountXof) || input.amountXof <= 0) {
      return err(domainError('VALIDATION_ERROR', 'Montant de remboursement invalide.'))
    }

    const payment = await this.repository.findPaymentById(input.paymentId)
    if (!payment || payment.direction !== 'payment' || payment.status !== 'succeeded') {
      return err(domainError('NOT_FOUND', 'Paiement réussi introuvable pour remboursement.'))
    }

    if (input.amountXof > payment.amountXof) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Le montant remboursé ne peut pas dépasser le paiement initial.',
        ),
      )
    }

    const provider = this.providers.get(payment.provider)
    if (!provider || !payment.providerReference) {
      return err(
        domainError('VALIDATION_ERROR', 'Fournisseur ou référence externe introuvable.'),
      )
    }

    const idempotencyKey = this.ids.uuidv7()
    const refundResult = await provider.refund({
      providerReference: payment.providerReference,
      amount: Money.of(input.amountXof),
      reason: input.reason,
      idempotencyKey,
    })

    const updated = await this.uow.run(async (tx) =>
      this.repository.recordRefundInTx(tx, {
        refundId: this.ids.uuidv7(),
        orderId: payment.orderId,
        provider: payment.provider,
        method: payment.method,
        amountXof: input.amountXof,
        status: refundResult.status,
        providerReference: refundResult.providerReference ?? null,
        recordedByAdminId: input.adminId,
        reason: input.reason,
        idempotencyKey,
        now: this.clock.now(),
      }),
    )

    return ok(updated)
  }
}
