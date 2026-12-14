import { and, eq, or } from 'drizzle-orm'
import type {
  PayableOrderSummary,
  PaymentProviderKind,
  PaymentRepository,
  PersistedPaymentRecord,
  ProviderPaymentStatus,
} from '@/modules/payments'
import { isUuid, uuidv7, type TransactionContext } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { orderEvents, orders, outboxEvents, payments, paymentWebhookEvents } from '../schema'
import { unwrapDrizzleTx, type DrizzleTx } from '../unit-of-work'

function mapPaymentRow(row: typeof payments.$inferSelect): PersistedPaymentRecord {
  return {
    id: row.id,
    orderId: row.orderId,
    provider: row.provider as PaymentProviderKind,
    method: row.method,
    direction: row.direction as 'payment' | 'refund',
    amountXof: row.amountXof,
    status: row.status as ProviderPaymentStatus,
    providerReference: row.providerReference,
    providerCheckoutUrl: row.providerCheckoutUrl,
  }
}

async function recomputeDerivedPaymentStatus(
  tx: DrizzleTx,
  orderId: string,
  now: Date,
): Promise<string> {
  const [order] = await tx
    .select({ id: orders.id, totalXof: orders.totalXof })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1)
  if (!order) {
    throw new Error(`Commande introuvable pour recalcul paiement : ${orderId}`)
  }

  const allPayments = await tx
    .select({
      direction: payments.direction,
      status: payments.status,
      amountXof: payments.amountXof,
    })
    .from(payments)
    .where(eq(payments.orderId, orderId))

  let succeededPaid = 0
  let succeededRefunded = 0
  for (const p of allPayments) {
    if (p.status !== 'succeeded') continue
    if (p.direction === 'payment') {
      succeededPaid += p.amountXof
    } else if (p.direction === 'refund') {
      succeededRefunded += p.amountXof
    }
  }

  const net = succeededPaid - succeededRefunded
  let derived: string
  if (net >= order.totalXof && order.totalXof > 0) {
    derived = 'paid'
  } else if (succeededPaid > 0 && net <= 0) {
    derived = 'refunded'
  } else if (succeededRefunded > 0 && net > 0) {
    derived = 'partially_refunded'
  } else {
    derived = 'unpaid'
  }

  await tx
    .update(orders)
    .set({
      paymentStatus: derived,
      updatedAt: now,
    })
    .where(eq(orders.id, orderId))

  return derived
}

export class DrizzlePaymentRepository implements PaymentRepository {
  constructor(private readonly db: CommerceDb) {}

  public async findOrderByNumberOrId(
    orderNumberOrId: string,
  ): Promise<PayableOrderSummary | null> {
    const matcher = isUuid(orderNumberOrId)
      ? or(eq(orders.id, orderNumberOrId), eq(orders.orderNumber, orderNumberOrId))
      : eq(orders.orderNumber, orderNumberOrId)

    const [row] = await this.db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        totalXof: orders.totalXof,
        buyerPhoneE164: orders.buyerPhoneE164,
        customerUserId: orders.customerUserId,
      })
      .from(orders)
      .where(matcher)
      .limit(1)

    return row ?? null
  }

  public async findPaymentById(paymentId: string): Promise<PersistedPaymentRecord | null> {
    if (!isUuid(paymentId)) return null
    const [row] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .limit(1)
    return row ? mapPaymentRow(row) : null
  }

  public async findPaymentByProviderReference(
    provider: PaymentProviderKind,
    providerReference: string,
  ): Promise<PersistedPaymentRecord | null> {
    const [row] = await this.db
      .select()
      .from(payments)
      .where(
        and(eq(payments.provider, provider), eq(payments.providerReference, providerReference)),
      )
      .limit(1)
    return row ? mapPaymentRow(row) : null
  }

  public async createPendingPayment(input: {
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
  }): Promise<PersistedPaymentRecord> {
    const [inserted] = await this.db
      .insert(payments)
      .values({
        id: input.id,
        orderId: input.orderId,
        provider: input.provider,
        method: input.method,
        direction: 'payment',
        amountXof: input.amountXof,
        currency: 'XOF',
        status: 'pending',
        payerPhoneE164: input.payerPhoneE164,
        providerReference: input.providerReference,
        providerCheckoutUrl: input.providerCheckoutUrl,
        idempotencyKey: input.idempotencyKey,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning()

    return mapPaymentRow(inserted!)
  }

  public async recordWebhookEvent(input: {
    readonly id: string
    readonly provider: PaymentProviderKind
    readonly providerEventId: string
    readonly payload: Record<string, unknown>
    readonly signatureValid: boolean
    readonly receivedAt: Date
    readonly processingError?: string | null
  }): Promise<{ readonly alreadyExists: boolean }> {
    const inserted = await this.db
      .insert(paymentWebhookEvents)
      .values({
        id: input.id,
        provider: input.provider,
        providerEventId: input.providerEventId,
        payload: input.payload,
        signatureValid: input.signatureValid,
        receivedAt: input.receivedAt,
        processingError: input.processingError ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: paymentWebhookEvents.id })

    return { alreadyExists: inserted.length === 0 }
  }

  public async markWebhookProcessed(
    provider: PaymentProviderKind,
    providerEventId: string,
    processedAt: Date,
    error?: string | null,
  ): Promise<void> {
    await this.db
      .update(paymentWebhookEvents)
      .set({
        processedAt,
        processingError: error ?? null,
      })
      .where(
        and(
          eq(paymentWebhookEvents.provider, provider),
          eq(paymentWebhookEvents.providerEventId, providerEventId),
        ),
      )
  }

  public async applyPaymentStatusInTx(
    txCtx: TransactionContext,
    input: {
      readonly paymentId: string
      readonly orderId: string
      readonly status: ProviderPaymentStatus
      readonly providerPayload: Record<string, unknown>
      readonly now: Date
    },
  ): Promise<{ readonly derivedOrderPaymentStatus: string }> {
    const tx = unwrapDrizzleTx(txCtx)

    await tx
      .update(payments)
      .set({
        status: input.status,
        providerPayload: input.providerPayload,
        succeededAt: input.status === 'succeeded' ? input.now : null,
        updatedAt: input.now,
      })
      .where(eq(payments.id, input.paymentId))

    const derived = await recomputeDerivedPaymentStatus(tx, input.orderId, input.now)

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: input.orderId,
      type: 'payment_recorded',
      actorType: 'system',
      data: {
        paymentId: input.paymentId,
        status: input.status,
        derivedOrderPaymentStatus: derived,
      },
      createdAt: input.now,
    })

    if (input.status === 'succeeded') {
      await tx.insert(outboxEvents).values({
        id: uuidv7(),
        eventType: 'payment.recorded',
        aggregateType: 'order',
        aggregateId: input.orderId,
        payload: {
          orderId: input.orderId,
          paymentId: input.paymentId,
          paymentStatus: derived,
        },
        status: 'pending',
        nextAttemptAt: input.now,
        createdAt: input.now,
      })
    }

    return { derivedOrderPaymentStatus: derived }
  }

  public async recordRefundInTx(
    txCtx: TransactionContext,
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
  ): Promise<{ readonly derivedOrderPaymentStatus: string }> {
    const tx = unwrapDrizzleTx(txCtx)

    await tx.insert(payments).values({
      id: input.refundId,
      orderId: input.orderId,
      provider: input.provider,
      method: input.method,
      direction: 'refund',
      amountXof: input.amountXof,
      currency: 'XOF',
      status: input.status,
      providerReference: input.providerReference,
      manualReference: input.reason,
      recordedByAdminId: input.recordedByAdminId,
      idempotencyKey: input.idempotencyKey,
      succeededAt: input.status === 'succeeded' ? input.now : null,
      createdAt: input.now,
      updatedAt: input.now,
    })

    const derived = await recomputeDerivedPaymentStatus(tx, input.orderId, input.now)

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: input.orderId,
      type: 'payment_recorded',
      actorType: 'admin',
      actorId: input.recordedByAdminId,
      data: {
        refundId: input.refundId,
        amountXof: input.amountXof,
        reason: input.reason,
        derivedOrderPaymentStatus: derived,
      },
      createdAt: input.now,
    })

    return { derivedOrderPaymentStatus: derived }
  }
}
