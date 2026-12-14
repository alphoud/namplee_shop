import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type {
  CommercialDocumentRepository,
  IssuedCommercialDocument,
} from '@/modules/legal'
import {
  deriveOrderPaymentStatus,
  type AssignShipmentPersistenceInput,
  type BuyerConfirmationMethod,
  type CancelReason,
  type ContactReputationRecord,
  type OrderItemRecord,
  type OrderPaymentStatus,
  type OrderRecord,
  type OrderRepository,
  type OrderStatus,
  type OrderTimelineEvent,
  type NewOrderPersistenceData,
  type RecipientConfirmationMethod,
  type RecordManualPaymentPersistenceInput,
  type ShipmentFailureReason,
  type ShipmentMethod,
  type ShipmentRecord,
  type ShipmentStatus,
} from '@/modules/orders'
import {
  domainError,
  err,
  ok,
  uuidv7,
  type DomainError,
  type Locale,
  type Result,
  type TransactionContext,
} from '@/modules/shared'
import type { CommerceDb } from '../client'
import {
  auditLog,
  carts,
  commercialDocuments,
  consentRecords,
  contactReputation,
  orderEvents,
  orderItems,
  orders,
  outboxEvents,
  payments,
  shipments,
} from '../schema'
import { unwrapDrizzleTx, type DrizzleTx } from '../unit-of-work'

function mapOrderRow(
  row: typeof orders.$inferSelect,
  items: ReadonlyArray<typeof orderItems.$inferSelect>,
): OrderRecord {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    channel: row.channel as OrderRecord['channel'],
    customerUserId: row.customerUserId,
    locale: row.locale as Locale,
    status: row.status as OrderStatus,
    version: row.version,
    buyerName: row.buyerName,
    buyerPhoneE164: row.buyerPhoneE164,
    buyerEmail: row.buyerEmail,
    buyerCountryCode: row.buyerCountryCode,
    buyerWhatsapp: row.buyerWhatsapp,
    isForSomeoneElse: row.isForSomeoneElse,
    isSurprise: row.isSurprise,
    recipientName: row.recipientName,
    recipientPhoneE164: row.recipientPhoneE164,
    recipientAltPhoneE164: row.recipientAltPhoneE164,
    deliveryZoneId: row.deliveryZoneId,
    deliveryZoneName: row.deliveryZoneName,
    deliveryCommune: row.deliveryCommune,
    deliveryNeighborhood: row.deliveryNeighborhood,
    deliveryLandmark: row.deliveryLandmark,
    deliveryAddressLine: row.deliveryAddressLine,
    deliveryLat: row.deliveryLat,
    deliveryLng: row.deliveryLng,
    deliveryInstructions: row.deliveryInstructions,
    preferredDeliverySlot: row.preferredDeliverySlot as OrderRecord['preferredDeliverySlot'],
    giftMessage: row.giftMessage,
    hidePricesOnSlip: row.hidePricesOnSlip,
    buyerConfirmedAt: row.buyerConfirmedAt,
    buyerConfirmationMethod: row.buyerConfirmationMethod as BuyerConfirmationMethod | null,
    recipientConfirmedAt: row.recipientConfirmedAt,
    recipientConfirmationMethod:
      row.recipientConfirmationMethod as RecipientConfirmationMethod | null,
    confirmationExpiresAt: row.confirmationExpiresAt,
    confirmationTokenHash: row.confirmationTokenHash,
    confirmationCodeHash: row.confirmationCodeHash,
    payer: row.payer as OrderRecord['payer'],
    paymentMethod: row.paymentMethod as OrderRecord['paymentMethod'],
    paymentTiming: row.paymentTiming as OrderRecord['paymentTiming'],
    paymentStatus: row.paymentStatus as OrderPaymentStatus,
    subtotalXof: row.subtotalXof,
    discountXof: row.discountXof,
    shippingFeeXof: row.shippingFeeXof,
    taxIncludedXof: row.taxIncludedXof,
    totalXof: row.totalXof,
    termsVersion: row.termsVersion,
    privacyVersion: row.privacyVersion,
    acceptedTermsAt: row.acceptedTermsAt,
    idempotencyKey: row.idempotencyKey,
    requestFingerprint: row.requestFingerprint,
    cancelReason: row.cancelReason as CancelReason | null,
    cancelNote: row.cancelNote,
    internalNotes: row.internalNotes,
    placedAt: row.placedAt,
    confirmedAt: row.confirmedAt,
    dispatchedAt: row.dispatchedAt,
    deliveredAt: row.deliveredAt,
    cancelledAt: row.cancelledAt,
    items: items.map(
      (i): OrderItemRecord => ({
        id: i.id,
        orderId: i.orderId,
        variantId: i.variantId,
        sku: i.sku,
        productName: i.productName,
        formatLabel: i.formatLabel,
        unitPriceXof: i.unitPriceXof,
        quantity: i.quantity,
        lineTotalXof: i.lineTotalXof,
      }),
    ),
  }
}

function mapShipmentRow(row: typeof shipments.$inferSelect): ShipmentRecord {
  return {
    id: row.id,
    orderId: row.orderId,
    attemptNo: row.attemptNo,
    method: row.method as ShipmentMethod,
    courierId: row.courierId,
    courierName: row.courierName,
    courierPhoneE164: row.courierPhoneE164,
    providerCode: row.providerCode,
    providerReference: row.providerReference,
    providerTrackingUrl: row.providerTrackingUrl,
    status: row.status as ShipmentStatus,
    failureReason: row.failureReason as ShipmentFailureReason | null,
    costXof: row.costXof,
    cashToCollectXof: row.cashToCollectXof,
    cashCollectedXof: row.cashCollectedXof,
    cashCollectedAt: row.cashCollectedAt,
    cashRemittedAt: row.cashRemittedAt,
    cashRemittedToAdminId: row.cashRemittedToAdminId,
    version: row.version,
  }
}

async function loadOrderWithItems(
  executor: CommerceDb | DrizzleTx,
  orderId: string,
): Promise<OrderRecord | null> {
  const rows = await executor.select().from(orders).where(eq(orders.id, orderId)).limit(1)
  const row = rows[0]
  if (!row) return null
  const items = await executor.select().from(orderItems).where(eq(orderItems.orderId, orderId))
  return mapOrderRow(row, items)
}

export class DrizzleOrderRepository implements OrderRepository, CommercialDocumentRepository {
  constructor(private readonly db: CommerceDb) {}

  public async findByIdempotencyKey(idempotencyKey: string): Promise<OrderRecord | null> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(eq(orders.idempotencyKey, idempotencyKey))
      .limit(1)
    const row = rows[0]
    if (!row) return null
    const items = await this.db.select().from(orderItems).where(eq(orderItems.orderId, row.id))
    return mapOrderRow(row, items)
  }

  public async findById(orderId: string): Promise<OrderRecord | null> {
    return loadOrderWithItems(this.db, orderId)
  }

  public async findByOrderNumber(orderNumber: string): Promise<OrderRecord | null> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1)
    const row = rows[0]
    if (!row) return null
    const items = await this.db.select().from(orderItems).where(eq(orderItems.orderId, row.id))
    return mapOrderRow(row, items)
  }

  public async listOrders(filters?: {
    readonly status?: OrderStatus
    readonly limit?: number
  }): Promise<OrderRecord[]> {
    const limit = filters?.limit ?? 50
    const rows = filters?.status
      ? await this.db
          .select()
          .from(orders)
          .where(eq(orders.status, filters.status))
          .orderBy(desc(orders.createdAt))
          .limit(limit)
      : await this.db.select().from(orders).orderBy(desc(orders.createdAt)).limit(limit)

    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const allItems = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, ids))

    const byOrder = new Map<string, Array<typeof orderItems.$inferSelect>>()
    for (const item of allItems) {
      const list = byOrder.get(item.orderId) ?? []
      list.push(item)
      byOrder.set(item.orderId, list)
    }

    return rows.map((r) => mapOrderRow(r, byOrder.get(r.id) ?? []))
  }

  public async listOrderEvents(orderId: string): Promise<OrderTimelineEvent[]> {
    const rows = await this.db
      .select({
        id: orderEvents.id,
        type: orderEvents.type,
        fromStatus: orderEvents.fromStatus,
        toStatus: orderEvents.toStatus,
        createdAt: orderEvents.createdAt,
      })
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId))
      .orderBy(asc(orderEvents.createdAt))
    return rows
  }

  public async getContactReputation(phoneE164: string): Promise<ContactReputationRecord | null> {
    const rows = await this.db
      .select()
      .from(contactReputation)
      .where(eq(contactReputation.phoneE164, phoneE164))
      .limit(1)
    const row = rows[0]
    if (!row) return null
    return {
      phoneE164: row.phoneE164,
      ordersCount: row.ordersCount,
      deliveredCount: row.deliveredCount,
      unconfirmedExpiredCount: row.unconfirmedExpiredCount,
      failedDeliveryCount: row.failedDeliveryCount,
      requirePrepayment: row.requirePrepayment,
      blocked: row.blocked,
      blockedReason: row.blockedReason,
    }
  }

  public async countPendingConfirmationByBuyerPhone(phoneE164: string): Promise<number> {
    const res = await this.db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM commerce.orders
       WHERE buyer_phone_e164 = ${phoneE164}
         AND status = 'pending_confirmation'
    `)
    return res.rows[0]?.count ?? 0
  }

  public async nextDocumentNumber(
    txCtx: TransactionContext,
    docType: 'order' | 'receipt' | 'invoice' | 'credit_note',
    prefix: string,
    year: number,
    padLength = 6,
  ): Promise<string> {
    const tx = unwrapDrizzleTx(txCtx)
    const res = await tx.execute<{ last_value: number }>(sql`
      INSERT INTO commerce.document_sequences (doc_type, year, last_value)
      VALUES (${docType}, ${year}, 1)
      ON CONFLICT (doc_type, year) DO UPDATE
        SET last_value = commerce.document_sequences.last_value + 1
      RETURNING last_value
    `)
    const seq = res.rows[0]?.last_value ?? 1
    return `${prefix}-${year}-${String(seq).padStart(padLength, '0')}`
  }

  public async nextSequenceNumber(
    txCtx: TransactionContext,
    docType: 'receipt' | 'invoice' | 'credit_note',
    prefix: string,
    year: number,
  ): Promise<string> {
    return this.nextDocumentNumber(txCtx, docType, prefix, year, 5)
  }

  public async insertDocument(
    txCtx: TransactionContext,
    doc: IssuedCommercialDocument,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    await tx.insert(commercialDocuments).values({
      id: doc.id,
      orderId: doc.orderId,
      type: doc.type,
      number: doc.number,
      issuedAt: doc.issuedAt,
      sellerSnapshot: doc.sellerSnapshot,
      buyerSnapshot: doc.buyerSnapshot,
      linesSnapshot: doc.linesSnapshot,
      totalsSnapshot: doc.totalsSnapshot,
      legalMentions: doc.legalMentions,
    })
  }

  public async createOrderInTx(
    txCtx: TransactionContext,
    data: NewOrderPersistenceData,
  ): Promise<OrderRecord> {
    const tx = unwrapDrizzleTx(txCtx)
    const o = data.order

    await tx.insert(orders).values({
      id: o.id,
      orderNumber: o.orderNumber,
      channel: o.channel,
      customerUserId: o.customerUserId,
      locale: o.locale,
      status: o.status,
      version: 0,
      buyerName: o.buyerName,
      buyerPhoneE164: o.buyerPhoneE164,
      buyerEmail: o.buyerEmail,
      buyerCountryCode: o.buyerCountryCode,
      buyerWhatsapp: o.buyerWhatsapp,
      isForSomeoneElse: o.isForSomeoneElse,
      isSurprise: o.isSurprise,
      recipientName: o.recipientName,
      recipientPhoneE164: o.recipientPhoneE164,
      recipientAltPhoneE164: o.recipientAltPhoneE164,
      deliveryZoneId: o.deliveryZoneId,
      deliveryZoneName: o.deliveryZoneName,
      deliveryCommune: o.deliveryCommune,
      deliveryNeighborhood: o.deliveryNeighborhood,
      deliveryLandmark: o.deliveryLandmark,
      deliveryAddressLine: o.deliveryAddressLine,
      deliveryLat: o.deliveryLat,
      deliveryLng: o.deliveryLng,
      deliveryInstructions: o.deliveryInstructions,
      preferredDeliverySlot: o.preferredDeliverySlot,
      giftMessage: o.giftMessage,
      hidePricesOnSlip: o.hidePricesOnSlip,
      buyerConfirmedAt: o.buyerConfirmedAt,
      buyerConfirmationMethod: o.buyerConfirmationMethod,
      recipientConfirmedAt: o.recipientConfirmedAt,
      recipientConfirmationMethod: o.recipientConfirmationMethod,
      confirmationExpiresAt: o.confirmationExpiresAt,
      confirmationTokenHash: o.confirmationTokenHash,
      confirmationCodeHash: o.confirmationCodeHash,
      payer: o.payer,
      paymentMethod: o.paymentMethod,
      paymentTiming: o.paymentTiming,
      paymentStatus: o.paymentStatus,
      currency: 'XOF',
      subtotalXof: o.subtotalXof,
      discountXof: o.discountXof,
      shippingFeeXof: o.shippingFeeXof,
      taxIncludedXof: o.taxIncludedXof,
      totalXof: o.totalXof,
      pricingSnapshot: o.pricingSnapshot,
      termsVersion: o.termsVersion,
      privacyVersion: o.privacyVersion,
      acceptedTermsAt: o.acceptedTermsAt,
      idempotencyKey: o.idempotencyKey,
      requestFingerprint: o.requestFingerprint,
      clientIpHash: o.clientIpHash,
      riskFlags: o.riskFlags,
      cancelReason: o.cancelReason,
      cancelNote: o.cancelNote,
      internalNotes: o.internalNotes,
      placedAt: o.placedAt,
      confirmedAt: o.confirmedAt,
      dispatchedAt: o.dispatchedAt,
      deliveredAt: o.deliveredAt,
      cancelledAt: o.cancelledAt,
    })

    if (data.items.length > 0) {
      await tx.insert(orderItems).values(
        data.items.map((item) => ({
          id: item.id,
          orderId: o.id,
          variantId: item.variantId,
          sku: item.sku,
          productName: item.productName,
          formatLabel: item.formatLabel,
          unitPriceXof: item.unitPriceXof,
          quantity: item.quantity,
          lineTotalXof: item.lineTotalXof,
        })),
      )
    }

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: o.id,
      type: 'status_changed',
      fromStatus: null,
      toStatus: o.status,
      actorType: data.actorType,
      actorId: data.actorId,
      data: { channel: o.channel },
    })

    for (const consent of data.consents) {
      await tx.insert(consentRecords).values({
        id: uuidv7(),
        subjectType: o.customerUserId ? 'user' : 'order_buyer',
        subjectRef: o.customerUserId ?? o.buyerPhoneE164,
        purpose: consent.purpose,
        granted: consent.granted,
        documentVersion: consent.documentVersion,
        source: data.actorType === 'admin' ? 'admin' : 'checkout',
        ipHash: consent.ipHash,
      })
    }

    await tx.execute(sql`
      INSERT INTO commerce.contact_reputation (phone_e164, orders_count, updated_at)
      VALUES (${o.buyerPhoneE164}, 1, now())
      ON CONFLICT (phone_e164) DO UPDATE
        SET orders_count = commerce.contact_reputation.orders_count + 1,
            updated_at = now()
    `)

    if (data.cartId) {
      await tx
        .update(carts)
        .set({ status: 'converted', convertedOrderId: o.id, updatedAt: o.placedAt })
        .where(eq(carts.id, data.cartId))
    }

    await tx.insert(outboxEvents).values({
      id: uuidv7(),
      eventType: data.outboxEventType,
      aggregateType: 'order',
      aggregateId: o.id,
      payload: data.outboxPayload,
      status: 'pending',
      nextAttemptAt: o.placedAt,
      createdAt: o.placedAt,
    })

    const created = await loadOrderWithItems(tx, o.id)
    if (!created) {
      throw new Error('Impossible de relire la commande fraîchement créée.')
    }
    return created
  }

  public async confirmByBuyerLinkInTx(
    txCtx: TransactionContext,
    orderId: string,
    now: Date,
    isForSomeoneElse: boolean,
  ): Promise<Result<OrderRecord, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)

    const updated = await tx.execute<{ id: string }>(sql`
      UPDATE commerce.orders
         SET status = 'confirmed',
             version = version + 1,
             buyer_confirmed_at = ${now},
             buyer_confirmation_method = 'link',
             confirmed_at = ${now},
             confirmation_token_hash = NULL,
             recipient_confirmed_at = CASE WHEN ${!isForSomeoneElse} THEN ${now} ELSE recipient_confirmed_at END,
             recipient_confirmation_method = CASE WHEN ${!isForSomeoneElse} THEN 'same_as_buyer' ELSE recipient_confirmation_method END,
             updated_at = ${now}
       WHERE id = ${orderId}
         AND status = 'pending_confirmation'
         AND confirmation_expires_at > ${now}
      RETURNING id
    `)

    if (!updated.rows[0]) {
      return err(
        domainError(
          'CONFIRMATION_EXPIRED',
          'Cette commande a déjà expiré ou a changé de statut.',
        ),
      )
    }

    const refreshed = await loadOrderWithItems(tx, orderId)
    if (!refreshed) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId,
      type: 'buyer_confirmed',
      fromStatus: 'pending_confirmation',
      toStatus: 'confirmed',
      actorType: 'customer',
      data: { method: 'link' },
    })

    await tx.insert(outboxEvents).values({
      id: uuidv7(),
      eventType: 'order.confirmed',
      aggregateType: 'order',
      aggregateId: orderId,
      payload: {
        orderId,
        orderNumber: refreshed.orderNumber,
        buyerName: refreshed.buyerName,
        buyerEmail: refreshed.buyerEmail,
        locale: refreshed.locale,
      },
      status: 'pending',
      nextAttemptAt: now,
      createdAt: now,
    })

    return ok(refreshed)
  }

  public async confirmByAdminInTx(
    txCtx: TransactionContext,
    params: {
      readonly orderId: string
      readonly expectedVersion: number
      readonly target: 'buyer' | 'recipient'
      readonly buyerMethod?: BuyerConfirmationMethod
      readonly recipientMethod?: RecipientConfirmationMethod
      readonly adminId: string
      readonly now: Date
    },
  ): Promise<Result<OrderRecord, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const current = await loadOrderWithItems(tx, params.orderId)
    if (!current) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    if (params.target === 'buyer') {
      const method = params.buyerMethod ?? 'phone_call'
      const autoRecipient = !current.isForSomeoneElse
      const updated = await tx.execute<{ id: string }>(sql`
        UPDATE commerce.orders
           SET status = 'confirmed',
               version = version + 1,
               buyer_confirmed_at = ${params.now},
               buyer_confirmation_method = ${method},
               confirmed_at = ${params.now},
               recipient_confirmed_at = CASE WHEN ${autoRecipient} THEN ${params.now} ELSE recipient_confirmed_at END,
               recipient_confirmation_method = CASE WHEN ${autoRecipient} THEN 'same_as_buyer' ELSE recipient_confirmation_method END,
               updated_at = ${params.now}
         WHERE id = ${params.orderId}
           AND version = ${params.expectedVersion}
           AND status = 'pending_confirmation'
        RETURNING id
      `)

      if (!updated.rows[0]) {
        return err(
          domainError(
            'CONFLICT_STALE_ORDER',
            "Cette commande a été modifiée par quelqu'un d'autre, rechargez.",
          ),
        )
      }

      await tx.insert(orderEvents).values({
        id: uuidv7(),
        orderId: params.orderId,
        type: 'buyer_confirmed',
        fromStatus: 'pending_confirmation',
        toStatus: 'confirmed',
        actorType: 'admin',
        actorId: params.adminId,
        data: { method },
      })

      await tx.insert(outboxEvents).values({
        id: uuidv7(),
        eventType: 'order.confirmed',
        aggregateType: 'order',
        aggregateId: params.orderId,
        payload: {
          orderId: params.orderId,
          orderNumber: current.orderNumber,
          buyerName: current.buyerName,
          buyerEmail: current.buyerEmail,
          locale: current.locale,
        },
        status: 'pending',
        nextAttemptAt: params.now,
        createdAt: params.now,
      })
    } else {
      const method = params.recipientMethod ?? 'phone_call'
      const updated = await tx.execute<{ id: string }>(sql`
        UPDATE commerce.orders
           SET version = version + 1,
               recipient_confirmed_at = ${params.now},
               recipient_confirmation_method = ${method},
               updated_at = ${params.now}
         WHERE id = ${params.orderId}
           AND version = ${params.expectedVersion}
        RETURNING id
      `)

      if (!updated.rows[0]) {
        return err(
          domainError(
            'CONFLICT_STALE_ORDER',
            "Cette commande a été modifiée par quelqu'un d'autre, rechargez.",
          ),
        )
      }

      await tx.insert(orderEvents).values({
        id: uuidv7(),
        orderId: params.orderId,
        type: 'recipient_confirmed',
        fromStatus: current.status,
        toStatus: current.status,
        actorType: 'admin',
        actorId: params.adminId,
        data: { method },
      })
    }

    const refreshed = await loadOrderWithItems(tx, params.orderId)
    return refreshed ? ok(refreshed) : err(domainError('NOT_FOUND', 'Commande introuvable.'))
  }

  public async recordContactAttemptInTx(
    txCtx: TransactionContext,
    params: {
      readonly orderId: string
      readonly target: 'buyer' | 'recipient'
      readonly channel: 'call' | 'whatsapp'
      readonly outcome: 'reached' | 'no_answer' | 'wrong_number'
      readonly note?: string | null
      readonly adminId: string
    },
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: params.orderId,
      type: 'contact_attempt',
      actorType: 'admin',
      actorId: params.adminId,
      data: {
        target: params.target,
        channel: params.channel,
        outcome: params.outcome,
        note: params.note ?? null,
      },
    })
  }

  public async claimExpiredUnconfirmedOrdersInTx(
    txCtx: TransactionContext,
    now: Date,
    reputationThreshold: number,
    limit = 50,
  ): Promise<OrderRecord[]> {
    const tx = unwrapDrizzleTx(txCtx)
    const candidates = await tx.execute<{ id: string }>(sql`
      SELECT id
        FROM commerce.orders
       WHERE status = 'pending_confirmation'
         AND confirmation_expires_at <= ${now}
       ORDER BY confirmation_expires_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT ${limit}
    `)

    const expired: OrderRecord[] = []
    for (const row of candidates.rows) {
      const updated = await tx.execute<{ id: string }>(sql`
        UPDATE commerce.orders
           SET status = 'cancelled',
               version = version + 1,
               cancel_reason = 'unconfirmed_timeout',
               cancelled_at = ${now},
               updated_at = ${now}
         WHERE id = ${row.id}
           AND status = 'pending_confirmation'
        RETURNING id
      `)
      if (!updated.rows[0]) continue

      const full = await loadOrderWithItems(tx, row.id)
      if (!full) continue

      await tx.insert(orderEvents).values({
        id: uuidv7(),
        orderId: full.id,
        type: 'status_changed',
        fromStatus: 'pending_confirmation',
        toStatus: 'cancelled',
        actorType: 'system',
        actorId: 'expireUnconfirmedOrders',
        data: { reason: 'unconfirmed_timeout' },
      })

      await tx.execute(sql`
        INSERT INTO commerce.contact_reputation (phone_e164, unconfirmed_expired_count, require_prepayment, updated_at)
        VALUES (${full.buyerPhoneE164}, 1, ${1 >= reputationThreshold}, ${now})
        ON CONFLICT (phone_e164) DO UPDATE
          SET unconfirmed_expired_count = commerce.contact_reputation.unconfirmed_expired_count + 1,
              require_prepayment = CASE
                WHEN commerce.contact_reputation.override_by_admin_id IS NOT NULL
                  THEN commerce.contact_reputation.require_prepayment
                ELSE (
                  commerce.contact_reputation.unconfirmed_expired_count + 1 +
                  commerce.contact_reputation.failed_delivery_count
                ) >= ${reputationThreshold}
              END,
              updated_at = ${now}
      `)

      await tx.insert(outboxEvents).values({
        id: uuidv7(),
        eventType: 'order.cancelled',
        aggregateType: 'order',
        aggregateId: full.id,
        payload: {
          orderId: full.id,
          orderNumber: full.orderNumber,
          buyerName: full.buyerName,
          buyerEmail: full.buyerEmail,
          locale: full.locale,
          reason: 'unconfirmed_timeout',
        },
        status: 'pending',
        nextAttemptAt: now,
        createdAt: now,
      })

      expired.push(full)
    }

    return expired
  }

  public async updateStatusOptimisticInTx(
    txCtx: TransactionContext,
    params: {
      readonly orderId: string
      readonly expectedVersion: number
      readonly allowedFrom: ReadonlyArray<OrderStatus>
      readonly toStatus: OrderStatus
      readonly patch?: {
        readonly cancelReason?: CancelReason | null
        readonly cancelNote?: string | null
        readonly dispatchedAt?: Date | null
        readonly deliveredAt?: Date | null
        readonly cancelledAt?: Date | null
      }
      readonly actorType: 'admin' | 'customer' | 'system'
      readonly actorId: string | null
      readonly eventData?: Record<string, unknown>
      readonly outboxEvent?: {
        readonly eventType: string
        readonly payload: Record<string, unknown>
      }
    },
  ): Promise<Result<OrderRecord, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const now = new Date()

    const prevRows = await tx
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, params.orderId))
      .limit(1)
    const prevStatus = prevRows[0]?.status ?? null

    const setValues: Partial<typeof orders.$inferInsert> = {
      status: params.toStatus,
      updatedAt: now,
    }
    if (params.patch?.cancelReason !== undefined) setValues.cancelReason = params.patch.cancelReason
    if (params.patch?.cancelNote !== undefined) setValues.cancelNote = params.patch.cancelNote
    if (params.patch?.dispatchedAt !== undefined) setValues.dispatchedAt = params.patch.dispatchedAt
    if (params.patch?.deliveredAt !== undefined) setValues.deliveredAt = params.patch.deliveredAt
    if (params.patch?.cancelledAt !== undefined) setValues.cancelledAt = params.patch.cancelledAt

    const updated = await tx
      .update(orders)
      .set({
        ...setValues,
        version: sql`${orders.version} + 1`,
      })
      .where(
        and(
          eq(orders.id, params.orderId),
          eq(orders.version, params.expectedVersion),
          inArray(orders.status, [...params.allowedFrom]),
        ),
      )
      .returning({ id: orders.id })

    if (!updated[0]) {
      return err(
        domainError(
          'CONFLICT_STALE_ORDER',
          "Cette commande a été modifiée par quelqu'un d'autre, rechargez.",
        ),
      )
    }

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: params.orderId,
      type: 'status_changed',
      fromStatus: prevStatus,
      toStatus: params.toStatus,
      actorType: params.actorType,
      actorId: params.actorId,
      data: params.eventData ?? {},
    })

    if (params.outboxEvent) {
      await tx.insert(outboxEvents).values({
        id: uuidv7(),
        eventType: params.outboxEvent.eventType,
        aggregateType: 'order',
        aggregateId: params.orderId,
        payload: params.outboxEvent.payload,
        status: 'pending',
        nextAttemptAt: now,
        createdAt: now,
      })
    }

    const refreshed = await loadOrderWithItems(tx, params.orderId)
    return refreshed ? ok(refreshed) : err(domainError('NOT_FOUND', 'Commande introuvable.'))
  }

  public async getActiveShipment(orderId: string): Promise<ShipmentRecord | null> {
    const rows = await this.db
      .select()
      .from(shipments)
      .where(
        and(
          eq(shipments.orderId, orderId),
          inArray(shipments.status, ['pending_assignment', 'assigned', 'picked_up']),
        ),
      )
      .limit(1)
    return rows[0] ? mapShipmentRow(rows[0]) : null
  }

  public async getActiveShipmentInTx(
    txCtx: TransactionContext,
    orderId: string,
  ): Promise<ShipmentRecord | null> {
    const tx = unwrapDrizzleTx(txCtx)
    const rows = await tx
      .select()
      .from(shipments)
      .where(
        and(
          eq(shipments.orderId, orderId),
          inArray(shipments.status, ['pending_assignment', 'assigned', 'picked_up']),
        ),
      )
      .limit(1)
    return rows[0] ? mapShipmentRow(rows[0]) : null
  }

  public async assignShipmentInTx(
    txCtx: TransactionContext,
    input: AssignShipmentPersistenceInput,
  ): Promise<ShipmentRecord> {
    const tx = unwrapDrizzleTx(txCtx)
    const now = new Date()

    const active = await this.getActiveShipmentInTx(txCtx, input.orderId)
    if (active) {
      const [updated] = await tx
        .update(shipments)
        .set({
          method: input.method,
          courierId: input.courierId ?? null,
          courierName: input.courierName ?? null,
          courierPhoneE164: input.courierPhoneE164 ?? null,
          providerCode: input.providerCode ?? null,
          providerReference: input.providerReference ?? null,
          providerTrackingUrl: input.providerTrackingUrl ?? null,
          costXof: input.costXof ?? null,
          cashToCollectXof: input.cashToCollectXof,
          status: 'assigned',
          assignedAt: now,
          version: sql`${shipments.version} + 1`,
          updatedAt: now,
        })
        .where(eq(shipments.id, active.id))
        .returning()

      await tx.insert(orderEvents).values({
        id: uuidv7(),
        orderId: input.orderId,
        type: 'shipment_updated',
        actorType: 'admin',
        actorId: input.adminId,
        data: {
          shipmentId: active.id,
          method: input.method,
          courierName: input.courierName ?? null,
          providerCode: input.providerCode ?? null,
        },
      })

      return mapShipmentRow(updated!)
    }

    const maxRes = await tx.execute<{ max_attempt: number }>(sql`
      SELECT COALESCE(MAX(attempt_no), 0)::int AS max_attempt
        FROM commerce.shipments
       WHERE order_id = ${input.orderId}
    `)
    const attemptNo = (maxRes.rows[0]?.max_attempt ?? 0) + 1

    const [created] = await tx
      .insert(shipments)
      .values({
        id: uuidv7(),
        orderId: input.orderId,
        attemptNo,
        method: input.method,
        courierId: input.courierId ?? null,
        courierName: input.courierName ?? null,
        courierPhoneE164: input.courierPhoneE164 ?? null,
        providerCode: input.providerCode ?? null,
        providerReference: input.providerReference ?? null,
        providerTrackingUrl: input.providerTrackingUrl ?? null,
        status: 'assigned',
        costXof: input.costXof ?? null,
        cashToCollectXof: input.cashToCollectXof,
        assignedAt: now,
      })
      .returning()

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: input.orderId,
      type: 'shipment_updated',
      actorType: 'admin',
      actorId: input.adminId,
      data: {
        shipmentId: created!.id,
        attemptNo,
        method: input.method,
        courierName: input.courierName ?? null,
        providerCode: input.providerCode ?? null,
      },
    })

    return mapShipmentRow(created!)
  }

  public async updateShipmentStatusInTx(
    txCtx: TransactionContext,
    params: {
      readonly shipmentId: string
      readonly status: ShipmentStatus
      readonly failureReason?: ShipmentFailureReason | null
      readonly proofNote?: string | null
      readonly now: Date
    },
  ): Promise<ShipmentRecord> {
    const tx = unwrapDrizzleTx(txCtx)
    const setValues: Partial<typeof shipments.$inferInsert> = {
      status: params.status,
      updatedAt: params.now,
    }
    if (params.status === 'picked_up') setValues.pickedUpAt = params.now
    if (params.status === 'delivered') setValues.deliveredAt = params.now
    if (params.status === 'failed') {
      setValues.failedAt = params.now
      setValues.failureReason = params.failureReason ?? 'other'
    }
    if (params.proofNote !== undefined) setValues.proofNote = params.proofNote

    const [updated] = await tx
      .update(shipments)
      .set({
        ...setValues,
        version: sql`${shipments.version} + 1`,
      })
      .where(eq(shipments.id, params.shipmentId))
      .returning()

    return mapShipmentRow(updated!)
  }

  public async createRetryShipmentInTx(
    txCtx: TransactionContext,
    orderId: string,
    cashToCollectXof: number,
  ): Promise<ShipmentRecord> {
    const tx = unwrapDrizzleTx(txCtx)
    const maxRes = await tx.execute<{ max_attempt: number }>(sql`
      SELECT COALESCE(MAX(attempt_no), 0)::int AS max_attempt
        FROM commerce.shipments
       WHERE order_id = ${orderId}
    `)
    const attemptNo = (maxRes.rows[0]?.max_attempt ?? 0) + 1

    const [created] = await tx
      .insert(shipments)
      .values({
        id: uuidv7(),
        orderId,
        attemptNo,
        method: 'internal_courier',
        status: 'pending_assignment',
        cashToCollectXof,
      })
      .returning()

    return mapShipmentRow(created!)
  }

  public async recordManualPaymentInTx(
    txCtx: TransactionContext,
    input: RecordManualPaymentPersistenceInput,
    orderTotalXof: number,
    now: Date,
  ): Promise<{ readonly paymentId: string; readonly derivedPaymentStatus: OrderPaymentStatus }> {
    const tx = unwrapDrizzleTx(txCtx)
    const paymentId = uuidv7()

    await tx
      .insert(payments)
      .values({
        id: paymentId,
        orderId: input.orderId,
        provider: 'manual',
        method: input.method,
        direction: 'payment',
        amountXof: input.amountXof,
        currency: 'XOF',
        status: 'succeeded',
        payerName: input.payerName ?? null,
        payerPhoneE164: input.payerPhoneE164 ?? null,
        manualReference: input.manualReference ?? null,
        proofMediaKey: input.proofMediaKey ?? null,
        recordedByAdminId: input.adminId,
        shipmentId: input.shipmentId ?? null,
        idempotencyKey: input.idempotencyKey,
        succeededAt: now,
      })
      .onConflictDoNothing({ target: payments.idempotencyKey })

    if (input.shipmentId) {
      await tx
        .update(shipments)
        .set({
          cashCollectedXof: input.amountXof,
          cashCollectedAt: now,
          updatedAt: now,
        })
        .where(eq(shipments.id, input.shipmentId))
    }

    const totalsRes = await tx.execute<{ paid: number; refunded: number }>(sql`
      SELECT
        COALESCE(SUM(CASE WHEN direction = 'payment' AND status = 'succeeded' THEN amount_xof ELSE 0 END), 0)::int AS paid,
        COALESCE(SUM(CASE WHEN direction = 'refund' AND status = 'succeeded' THEN amount_xof ELSE 0 END), 0)::int AS refunded
      FROM commerce.payments
      WHERE order_id = ${input.orderId}
    `)

    const derived = deriveOrderPaymentStatus({
      totalXof: orderTotalXof,
      succeededPaymentsXof: totalsRes.rows[0]?.paid ?? 0,
      succeededRefundsXof: totalsRes.rows[0]?.refunded ?? 0,
      hasPendingVerification: false,
    })

    await tx
      .update(orders)
      .set({
        paymentStatus: derived,
        updatedAt: now,
      })
      .where(eq(orders.id, input.orderId))

    await tx.insert(orderEvents).values({
      id: uuidv7(),
      orderId: input.orderId,
      type: 'payment_recorded',
      actorType: 'admin',
      actorId: input.adminId,
      data: {
        paymentId,
        method: input.method,
        amountXof: input.amountXof,
        derivedPaymentStatus: derived,
      },
    })

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorType: 'admin',
      actorId: input.adminId,
      action: 'payment.manual_recorded',
      entityType: 'order',
      entityId: input.orderId,
      diff: {
        paymentId,
        method: input.method,
        amountXof: input.amountXof,
        paymentStatus: derived,
      },
    })

    await tx.insert(outboxEvents).values({
      id: uuidv7(),
      eventType: 'payment.recorded',
      aggregateType: 'order',
      aggregateId: input.orderId,
      payload: {
        orderId: input.orderId,
        paymentId,
        amountXof: input.amountXof,
        paymentStatus: derived,
      },
      status: 'pending',
    })

    return { paymentId, derivedPaymentStatus: derived }
  }

  public async incrementReputationOutcomeInTx(
    txCtx: TransactionContext,
    phoneE164: string,
    outcome: 'delivered' | 'failed_delivery',
    reputationThreshold: number,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    if (outcome === 'delivered') {
      await tx.execute(sql`
        INSERT INTO commerce.contact_reputation (phone_e164, delivered_count, updated_at)
        VALUES (${phoneE164}, 1, now())
        ON CONFLICT (phone_e164) DO UPDATE
          SET delivered_count = commerce.contact_reputation.delivered_count + 1,
              updated_at = now()
      `)
    } else {
      await tx.execute(sql`
        INSERT INTO commerce.contact_reputation (phone_e164, failed_delivery_count, require_prepayment, updated_at)
        VALUES (${phoneE164}, 1, ${1 >= reputationThreshold}, now())
        ON CONFLICT (phone_e164) DO UPDATE
          SET failed_delivery_count = commerce.contact_reputation.failed_delivery_count + 1,
              require_prepayment = CASE
                WHEN commerce.contact_reputation.override_by_admin_id IS NOT NULL
                  THEN commerce.contact_reputation.require_prepayment
                ELSE (
                  commerce.contact_reputation.unconfirmed_expired_count +
                  commerce.contact_reputation.failed_delivery_count + 1
                ) >= ${reputationThreshold}
              END,
              updated_at = now()
      `)
    }
  }

  public async remitCourierCashInTx(
    txCtx: TransactionContext,
    shipmentId: string,
    adminId: string,
    now: Date,
  ): Promise<Result<ShipmentRecord, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const [updated] = await tx
      .update(shipments)
      .set({
        cashRemittedAt: now,
        cashRemittedToAdminId: adminId,
        updatedAt: now,
      })
      .where(
        and(
          eq(shipments.id, shipmentId),
          isNotNull(shipments.cashCollectedAt),
          isNull(shipments.cashRemittedAt),
        ),
      )
      .returning()

    if (!updated) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          "Aucune somme collectée en attente de remise pour cette expédition.",
        ),
      )
    }

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorType: 'admin',
      actorId: adminId,
      action: 'shipment.cash_remitted',
      entityType: 'shipment',
      entityId: shipmentId,
      diff: { amountXof: updated.cashCollectedXof },
    })

    return ok(mapShipmentRow(updated))
  }

  public async listUnremittedCourierCash(): Promise<ShipmentRecord[]> {
    const rows = await this.db
      .select()
      .from(shipments)
      .where(and(isNotNull(shipments.cashCollectedAt), isNull(shipments.cashRemittedAt)))
      .orderBy(desc(shipments.cashCollectedAt))
    return rows.map(mapShipmentRow)
  }

  public async listCommercialDocuments(orderId: string): Promise<IssuedCommercialDocument[]> {
    const rows = await this.db
      .select()
      .from(commercialDocuments)
      .where(eq(commercialDocuments.orderId, orderId))
      .orderBy(desc(commercialDocuments.issuedAt))
    return rows.map((row) => ({
      id: row.id,
      orderId: row.orderId,
      type: row.type as IssuedCommercialDocument['type'],
      number: row.number ?? null,
      issuedAt: row.issuedAt,
      sellerSnapshot: row.sellerSnapshot,
      buyerSnapshot: row.buyerSnapshot,
      linesSnapshot: row.linesSnapshot,
      totalsSnapshot: row.totalsSnapshot,
      legalMentions: row.legalMentions,
    }))
  }

  public async findCommercialDocumentById(
    docId: string,
  ): Promise<IssuedCommercialDocument | null> {
    const [row] = await this.db
      .select()
      .from(commercialDocuments)
      .where(eq(commercialDocuments.id, docId))
      .limit(1)
    if (!row) return null
    return {
      id: row.id,
      orderId: row.orderId,
      type: row.type as IssuedCommercialDocument['type'],
      number: row.number ?? null,
      issuedAt: row.issuedAt,
      sellerSnapshot: row.sellerSnapshot,
      buyerSnapshot: row.buyerSnapshot,
      linesSnapshot: row.linesSnapshot,
      totalsSnapshot: row.totalsSnapshot,
      legalMentions: row.legalMentions,
    }
  }
}
