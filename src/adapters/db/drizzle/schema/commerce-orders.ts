import { sql } from 'drizzle-orm'
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const commerceSchema = pgSchema('commerce')

// ===== PANIER =====

export const carts = commerceSchema.table(
  'carts',
  {
    id: uuid('id').primaryKey(),
    tokenHash: text('token_hash').unique(),
    customerUserId: text('customer_user_id'),
    locale: text('locale').notNull().default('fr'),
    status: text('status').notNull().default('active'),
    convertedOrderId: uuid('converted_order_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('carts_status_chk', sql`${t.status} IN ('active','converted','abandoned')`),
    check(
      'carts_owner_chk',
      sql`${t.tokenHash} IS NOT NULL OR ${t.customerUserId} IS NOT NULL`,
    ),
    uniqueIndex('carts_active_customer_uidx')
      .on(t.customerUserId)
      .where(sql`${t.status} = 'active'`),
  ],
)

export const cartItems = commerceSchema.table(
  'cart_items',
  {
    cartId: uuid('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id').notNull(),
    quantity: integer('quantity').notNull(),
    addedVia: text('added_via').notNull().default('ui'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.cartId, t.variantId] }),
    check('cart_items_qty_chk', sql`${t.quantity} BETWEEN 1 AND 100`),
    check('cart_items_added_via_chk', sql`${t.addedVia} IN ('ui','assistant')`),
  ],
)

// ===== COMMANDES =====

export const orders = commerceSchema.table(
  'orders',
  {
    id: uuid('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    channel: text('channel').notNull(),
    customerUserId: text('customer_user_id'),
    locale: text('locale').notNull().default('fr'),
    status: text('status').notNull(),
    version: integer('version').notNull().default(0),

    // Acheteur
    buyerName: text('buyer_name').notNull(),
    buyerPhoneE164: text('buyer_phone_e164').notNull(),
    buyerEmail: text('buyer_email'),
    buyerCountryCode: char('buyer_country_code', { length: 2 }).notNull(),
    buyerWhatsapp: boolean('buyer_whatsapp').notNull().default(true),

    // Destinataire
    isForSomeoneElse: boolean('is_for_someone_else').notNull(),
    isSurprise: boolean('is_surprise').notNull().default(false),
    recipientName: text('recipient_name').notNull(),
    recipientPhoneE164: text('recipient_phone_e164').notNull(),
    recipientAltPhoneE164: text('recipient_alt_phone_e164'),
    deliveryZoneId: text('delivery_zone_id').notNull(),
    deliveryZoneName: text('delivery_zone_name').notNull(),
    deliveryCommune: text('delivery_commune').notNull(),
    deliveryNeighborhood: text('delivery_neighborhood').notNull(),
    deliveryLandmark: text('delivery_landmark').notNull(),
    deliveryAddressLine: text('delivery_address_line'),
    deliveryLat: numeric('delivery_lat', { precision: 9, scale: 6 }),
    deliveryLng: numeric('delivery_lng', { precision: 9, scale: 6 }),
    deliveryInstructions: text('delivery_instructions'),
    preferredDeliverySlot: text('preferred_delivery_slot').notNull().default('anytime'),
    giftMessage: text('gift_message'),
    hidePricesOnSlip: boolean('hide_prices_on_slip').notNull().default(false),

    // Confirmation
    buyerConfirmedAt: timestamp('buyer_confirmed_at', { withTimezone: true }),
    buyerConfirmationMethod: text('buyer_confirmation_method'),
    recipientConfirmedAt: timestamp('recipient_confirmed_at', { withTimezone: true }),
    recipientConfirmationMethod: text('recipient_confirmation_method'),
    confirmationExpiresAt: timestamp('confirmation_expires_at', { withTimezone: true }).notNull(),
    confirmationTokenHash: text('confirmation_token_hash'),
    confirmationCodeHash: text('confirmation_code_hash'),

    // Paiement
    payer: text('payer').notNull(),
    paymentMethod: text('payment_method').notNull(),
    paymentTiming: text('payment_timing').notNull(),
    paymentStatus: text('payment_status').notNull().default('unpaid'),

    // Montants (XOF entiers, TTC)
    currency: char('currency', { length: 3 }).notNull().default('XOF'),
    subtotalXof: integer('subtotal_xof').notNull(),
    discountXof: integer('discount_xof').notNull().default(0),
    shippingFeeXof: integer('shipping_fee_xof').notNull(),
    taxIncludedXof: integer('tax_included_xof').notNull().default(0),
    totalXof: integer('total_xof').notNull(),
    pricingSnapshot: jsonb('pricing_snapshot').$type<Record<string, unknown>>().notNull(),

    // Légal / anti-abus
    termsVersion: text('terms_version').notNull(),
    privacyVersion: text('privacy_version').notNull(),
    acceptedTermsAt: timestamp('accepted_terms_at', { withTimezone: true }).notNull(),
    idempotencyKey: uuid('idempotency_key').notNull().unique(),
    requestFingerprint: text('request_fingerprint').notNull(),
    clientIpHash: text('client_ip_hash'),
    riskFlags: text('risk_flags').array().notNull().default(sql`'{}'::text[]`),
    cancelReason: text('cancel_reason'),
    cancelNote: text('cancel_note'),
    internalNotes: text('internal_notes'),

    placedAt: timestamp('placed_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('orders_channel_chk', sql`${t.channel} IN ('web','assistant','whatsapp','phone','admin')`),
    check(
      'orders_status_chk',
      sql`${t.status} IN ('pending_confirmation','confirmed','preparing','ready_for_dispatch','out_for_delivery','delivered','delivery_failed','cancelled','returned')`,
    ),
    check('orders_recipient_phone_sn_chk', sql`${t.recipientPhoneE164} LIKE '+221%'`),
    check(
      'orders_delivery_instructions_len_chk',
      sql`${t.deliveryInstructions} IS NULL OR length(${t.deliveryInstructions}) <= 500`,
    ),
    check(
      'orders_slot_chk',
      sql`${t.preferredDeliverySlot} IN ('morning','afternoon','evening','anytime')`,
    ),
    check(
      'orders_gift_message_len_chk',
      sql`${t.giftMessage} IS NULL OR length(${t.giftMessage}) <= 280`,
    ),
    check(
      'orders_buyer_conf_method_chk',
      sql`${t.buyerConfirmationMethod} IS NULL OR ${t.buyerConfirmationMethod} IN ('link','whatsapp','phone_call','in_person','admin_created')`,
    ),
    check(
      'orders_recipient_conf_method_chk',
      sql`${t.recipientConfirmationMethod} IS NULL OR ${t.recipientConfirmationMethod} IN ('phone_call','whatsapp','same_as_buyer')`,
    ),
    check('orders_payer_chk', sql`${t.payer} IN ('buyer','recipient')`),
    check(
      'orders_payment_method_chk',
      sql`${t.paymentMethod} IN ('cash_on_delivery','mobile_money_manual','bank_transfer_manual','wave','orange_money','card_aggregator')`,
    ),
    check('orders_payment_timing_chk', sql`${t.paymentTiming} IN ('on_delivery','before_dispatch')`),
    check(
      'orders_payment_status_chk',
      sql`${t.paymentStatus} IN ('unpaid','pending_verification','paid','partially_refunded','refunded','voided')`,
    ),
    check('orders_payer_timing_chk', sql`${t.payer} = 'buyer' OR ${t.paymentTiming} = 'on_delivery'`),
    check('orders_currency_chk', sql`${t.currency} = 'XOF'`),
    check('orders_subtotal_chk', sql`${t.subtotalXof} >= 0`),
    check('orders_discount_chk', sql`${t.discountXof} >= 0`),
    check('orders_shipping_fee_chk', sql`${t.shippingFeeXof} >= 0`),
    check('orders_tax_included_chk', sql`${t.taxIncludedXof} >= 0`),
    check(
      'orders_total_formula_chk',
      sql`${t.totalXof} = ${t.subtotalXof} - ${t.discountXof} + ${t.shippingFeeXof}`,
    ),
    check(
      'orders_cancel_reason_chk',
      sql`${t.cancelReason} IS NULL OR ${t.cancelReason} IN ('buyer_request','unconfirmed_timeout','unreachable','out_of_stock','fraud_suspected','admin_other')`,
    ),
    // Garde-fous d'état §6.3
    check(
      'orders_guard_buyer_confirmed_chk',
      sql`${t.status} IN ('pending_confirmation','cancelled') OR ${t.buyerConfirmedAt} IS NOT NULL`,
    ),
    check(
      'orders_guard_recipient_confirmed_chk',
      sql`${t.status} NOT IN ('out_for_delivery','delivered') OR ${t.recipientConfirmedAt} IS NOT NULL`,
    ),
    check(
      'orders_guard_prepaid_chk',
      sql`NOT (${t.paymentTiming} = 'before_dispatch' AND ${t.status} IN ('out_for_delivery','delivered') AND ${t.paymentStatus} <> 'paid')`,
    ),
    check(
      'orders_guard_delivered_paid_chk',
      sql`${t.status} <> 'delivered' OR ${t.paymentStatus} IN ('paid','partially_refunded','refunded')`,
    ),
    check(
      'orders_guard_cancelled_reason_chk',
      sql`${t.status} <> 'cancelled' OR ${t.cancelReason} IS NOT NULL`,
    ),
    check(
      'orders_guard_self_recipient_method_chk',
      sql`${t.isForSomeoneElse} OR ${t.recipientConfirmationMethod} IS NULL OR ${t.recipientConfirmationMethod} = 'same_as_buyer'`,
    ),
    index('orders_status_created_idx').on(t.status, t.createdAt),
    index('orders_buyer_phone_idx').on(t.buyerPhoneE164),
    index('orders_recipient_phone_idx').on(t.recipientPhoneE164),
    index('orders_customer_user_idx').on(t.customerUserId),
    index('orders_pending_conf_expires_idx')
      .on(t.confirmationExpiresAt)
      .where(sql`${t.status} = 'pending_confirmation'`),
  ],
)

export const orderItems = commerceSchema.table(
  'order_items',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    variantId: uuid('variant_id').notNull(),
    sku: text('sku').notNull(),
    productName: text('product_name').notNull(),
    formatLabel: text('format_label').notNull(),
    unitPriceXof: integer('unit_price_xof').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalXof: integer('line_total_xof').notNull(),
  },
  (t) => [
    unique('order_items_order_variant_uq').on(t.orderId, t.variantId),
    check('order_items_unit_price_chk', sql`${t.unitPriceXof} > 0`),
    check('order_items_qty_chk', sql`${t.quantity} BETWEEN 1 AND 100`),
    check('order_items_line_total_chk', sql`${t.lineTotalXof} = ${t.unitPriceXof} * ${t.quantity}`),
  ],
)

export const orderEvents = commerceSchema.table(
  'order_events',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    type: text('type').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status'),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'order_events_type_chk',
      sql`${t.type} IN ('status_changed','buyer_confirmed','recipient_confirmed','contact_attempt','payment_recorded','shipment_updated','notification_sent','note_added','risk_flagged')`,
    ),
    check('order_events_actor_type_chk', sql`${t.actorType} IN ('admin','customer','system')`),
    index('order_events_order_created_idx').on(t.orderId, t.createdAt),
  ],
)

export const contactReputation = commerceSchema.table('contact_reputation', {
  phoneE164: text('phone_e164').primaryKey(),
  ordersCount: integer('orders_count').notNull().default(0),
  deliveredCount: integer('delivered_count').notNull().default(0),
  unconfirmedExpiredCount: integer('unconfirmed_expired_count').notNull().default(0),
  failedDeliveryCount: integer('failed_delivery_count').notNull().default(0),
  requirePrepayment: boolean('require_prepayment').notNull().default(false),
  blocked: boolean('blocked').notNull().default(false),
  blockedReason: text('blocked_reason'),
  overrideByAdminId: text('override_by_admin_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const documentSequences = commerceSchema.table(
  'document_sequences',
  {
    docType: text('doc_type').notNull(),
    year: integer('year').notNull(),
    lastValue: integer('last_value').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.docType, t.year] }),
    check('doc_seq_type_chk', sql`${t.docType} IN ('order','receipt','invoice','credit_note')`),
  ],
)

// ===== LIVRAISON =====

export const shipments = commerceSchema.table(
  'shipments',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    attemptNo: smallint('attempt_no').notNull().default(1),
    method: text('method').notNull(),
    courierId: text('courier_id'),
    courierName: text('courier_name'),
    courierPhoneE164: text('courier_phone_e164'),
    providerCode: text('provider_code'),
    providerReference: text('provider_reference'),
    providerTrackingUrl: text('provider_tracking_url'),
    status: text('status').notNull(),
    failureReason: text('failure_reason'),
    costXof: integer('cost_xof'),
    cashToCollectXof: integer('cash_to_collect_xof').notNull().default(0),
    cashCollectedXof: integer('cash_collected_xof'),
    cashCollectedAt: timestamp('cash_collected_at', { withTimezone: true }),
    cashRemittedAt: timestamp('cash_remitted_at', { withTimezone: true }),
    cashRemittedToAdminId: text('cash_remitted_to_admin_id'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    proofNote: text('proof_note'),
    proofMediaKey: text('proof_media_key'),
    version: integer('version').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('shipments_order_attempt_uq').on(t.orderId, t.attemptNo),
    uniqueIndex('shipments_active_order_uidx')
      .on(t.orderId)
      .where(sql`${t.status} IN ('pending_assignment','assigned','picked_up')`),
    check('shipments_method_chk', sql`${t.method} IN ('internal_courier','external_provider','pickup')`),
    check(
      'shipments_status_chk',
      sql`${t.status} IN ('pending_assignment','assigned','picked_up','delivered','failed','cancelled')`,
    ),
    check(
      'shipments_failure_reason_chk',
      sql`${t.failureReason} IS NULL OR ${t.failureReason} IN ('recipient_unreachable','address_not_found','refused','recipient_absent','rescheduled','other')`,
    ),
    check('shipments_cost_chk', sql`${t.costXof} IS NULL OR ${t.costXof} >= 0`),
    check('shipments_cash_to_collect_chk', sql`${t.cashToCollectXof} >= 0`),
    check('shipments_cash_collected_chk', sql`${t.cashCollectedXof} IS NULL OR ${t.cashCollectedXof} >= 0`),
    check(
      'shipments_internal_courier_chk',
      sql`${t.method} <> 'internal_courier' OR ${t.status} = 'pending_assignment' OR ${t.courierId} IS NOT NULL`,
    ),
    check(
      'shipments_external_provider_chk',
      sql`${t.method} <> 'external_provider' OR ${t.status} = 'pending_assignment' OR ${t.providerCode} IS NOT NULL`,
    ),
    check(
      'shipments_failed_reason_req_chk',
      sql`${t.status} <> 'failed' OR ${t.failureReason} IS NOT NULL`,
    ),
    check(
      'shipments_remitted_after_collected_chk',
      sql`${t.cashRemittedAt} IS NULL OR ${t.cashCollectedAt} IS NOT NULL`,
    ),
  ],
)

// ===== PAIEMENTS =====

export const payments = commerceSchema.table(
  'payments',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    provider: text('provider').notNull(),
    method: text('method').notNull(),
    direction: text('direction').notNull().default('payment'),
    amountXof: integer('amount_xof').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('XOF'),
    status: text('status').notNull(),
    payerName: text('payer_name'),
    payerPhoneE164: text('payer_phone_e164'),
    manualReference: text('manual_reference'),
    proofMediaKey: text('proof_media_key'),
    recordedByAdminId: text('recorded_by_admin_id'),
    shipmentId: uuid('shipment_id').references(() => shipments.id),
    providerReference: text('provider_reference'),
    providerCheckoutUrl: text('provider_checkout_url'),
    providerPayload: jsonb('provider_payload').$type<Record<string, unknown>>(),
    idempotencyKey: uuid('idempotency_key').notNull().unique(),
    succeededAt: timestamp('succeeded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payments_provider_ref_uidx')
      .on(t.provider, t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL`),
    check(
      'payments_provider_chk',
      sql`${t.provider} IN ('manual','wave','orange_money','paydunya','cinetpay')`,
    ),
    check(
      'payments_method_chk',
      sql`${t.method} IN ('cash','wave_transfer','orange_money_transfer','bank_transfer','other','wave_checkout','orange_money_api','card')`,
    ),
    check('payments_direction_chk', sql`${t.direction} IN ('payment','refund')`),
    check('payments_amount_chk', sql`${t.amountXof} > 0`),
    check('payments_status_chk', sql`${t.status} IN ('pending','succeeded','failed','cancelled')`),
    check(
      'payments_manual_admin_chk',
      sql`${t.provider} <> 'manual' OR ${t.recordedByAdminId} IS NOT NULL`,
    ),
    check(
      'payments_succeeded_at_chk',
      sql`${t.status} <> 'succeeded' OR ${t.succeededAt} IS NOT NULL`,
    ),
  ],
)

export const paymentWebhookEvents = commerceSchema.table(
  'payment_webhook_events',
  {
    id: uuid('id').primaryKey(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    signatureValid: boolean('signature_valid').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    processingError: text('processing_error'),
  },
  (t) => [unique('payment_webhook_events_provider_event_uq').on(t.provider, t.providerEventId)],
)
