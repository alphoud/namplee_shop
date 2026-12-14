import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { commerceSchema, orders } from './commerce-orders'

// ===== STOCK =====

export const inventoryLevels = commerceSchema.table(
  'inventory_levels',
  {
    variantId: uuid('variant_id').primaryKey(),
    sku: text('sku').notNull().unique(),
    onHand: integer('on_hand').notNull().default(0),
    reserved: integer('reserved').notNull().default(0),
    lowStockThreshold: integer('low_stock_threshold'),
    version: integer('version').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('inventory_on_hand_nonneg_chk', sql`${t.onHand} >= 0`),
    check('inventory_reserved_nonneg_chk', sql`${t.reserved} >= 0`),
    check('inventory_reserved_lte_on_hand_chk', sql`${t.reserved} <= ${t.onHand}`),
    check(
      'inventory_low_threshold_chk',
      sql`${t.lowStockThreshold} IS NULL OR ${t.lowStockThreshold} >= 0`,
    ),
  ],
)

export const productionBatches = commerceSchema.table(
  'production_batches',
  {
    id: uuid('id').primaryKey(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => inventoryLevels.variantId),
    lotCode: text('lot_code').notNull().unique(),
    quantity: integer('quantity').notNull(),
    producedOn: date('produced_on').notNull(),
    bestBefore: date('best_before'),
    paoMonths: smallint('pao_months'),
    notes: text('notes'),
    createdByAdminId: text('created_by_admin_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('production_batches_qty_chk', sql`${t.quantity} > 0`),
    check('production_batches_pao_chk', sql`${t.paoMonths} IS NULL OR ${t.paoMonths} > 0`),
  ],
)

export const stockMovements = commerceSchema.table(
  'stock_movements',
  {
    id: uuid('id').primaryKey(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => inventoryLevels.variantId),
    kind: text('kind').notNull(),
    onHandDelta: integer('on_hand_delta').notNull(),
    reservedDelta: integer('reserved_delta').notNull(),
    orderId: uuid('order_id').references(() => orders.id),
    batchId: uuid('batch_id').references(() => productionBatches.id),
    actorType: text('actor_type').notNull(),
    actorId: text('actor_id'),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'stock_movements_kind_chk',
      sql`${t.kind} IN ('production','reservation','reservation_release','dispatch','return_restock','adjustment','loss')`,
    ),
    check(
      'stock_movements_nonzero_delta_chk',
      sql`${t.onHandDelta} <> 0 OR ${t.reservedDelta} <> 0`,
    ),
    check('stock_movements_actor_type_chk', sql`${t.actorType} IN ('admin','customer','system')`),
    check(
      'stock_movements_reason_req_chk',
      sql`${t.kind} NOT IN ('adjustment','loss') OR ${t.reason} IS NOT NULL`,
    ),
    index('stock_movements_variant_created_idx').on(t.variantId, t.createdAt),
    index('stock_movements_order_idx').on(t.orderId),
  ],
)

export const backInStockRequests = commerceSchema.table(
  'back_in_stock_requests',
  {
    id: uuid('id').primaryKey(),
    variantId: uuid('variant_id').notNull(),
    channel: text('channel').notNull(),
    contact: text('contact').notNull(),
    locale: text('locale').notNull().default('fr'),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    consentTextVersion: text('consent_text_version').notNull(),
    status: text('status').notNull().default('waiting'),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    unsubscribeTokenHash: text('unsubscribe_token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('back_in_stock_channel_chk', sql`${t.channel} IN ('email','whatsapp')`),
    check('back_in_stock_status_chk', sql`${t.status} IN ('waiting','notified','cancelled')`),
    uniqueIndex('back_in_stock_waiting_uidx')
      .on(t.variantId, t.contact)
      .where(sql`${t.status} = 'waiting'`),
  ],
)

// ===== CLIENTES & CONSENTEMENTS =====

export const customerProfiles = commerceSchema.table('customer_profiles', {
  userId: text('user_id').primaryKey(),
  preferredLocale: text('preferred_locale').notNull().default('fr'),
  marketingEmailOptIn: boolean('marketing_email_opt_in').notNull().default(false),
  marketingWhatsappOptIn: boolean('marketing_whatsapp_opt_in').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
})

export const savedRecipients = commerceSchema.table(
  'saved_recipients',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull(),
    label: text('label').notNull(),
    recipientName: text('recipient_name').notNull(),
    recipientPhoneE164: text('recipient_phone_e164').notNull(),
    zoneId: text('zone_id').notNull(),
    commune: text('commune').notNull(),
    neighborhood: text('neighborhood').notNull(),
    landmark: text('landmark').notNull(),
    addressLine: text('address_line'),
    lat: numeric('lat', { precision: 9, scale: 6 }),
    lng: numeric('lng', { precision: 9, scale: 6 }),
    instructions: text('instructions'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('saved_recipients_phone_sn_chk', sql`${t.recipientPhoneE164} LIKE '+221%'`)],
)

export const consentRecords = commerceSchema.table(
  'consent_records',
  {
    id: uuid('id').primaryKey(),
    subjectType: text('subject_type').notNull(),
    subjectRef: text('subject_ref').notNull(),
    purpose: text('purpose').notNull(),
    granted: boolean('granted').notNull(),
    documentVersion: text('document_version'),
    source: text('source').notNull(),
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('consent_subject_type_chk', sql`${t.subjectType} IN ('user','order_buyer','contact')`),
    check(
      'consent_purpose_chk',
      sql`${t.purpose} IN ('terms','privacy','marketing_email','marketing_whatsapp','back_in_stock')`,
    ),
    check(
      'consent_source_chk',
      sql`${t.source} IN ('checkout','account','back_in_stock_form','admin')`,
    ),
  ],
)

// ===== DOCUMENTS COMMERCIAUX =====

export const commercialDocuments = commerceSchema.table(
  'commercial_documents',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    type: text('type').notNull(),
    number: text('number').unique(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    sellerSnapshot: jsonb('seller_snapshot').$type<Record<string, unknown>>().notNull(),
    buyerSnapshot: jsonb('buyer_snapshot').$type<Record<string, unknown>>().notNull(),
    linesSnapshot: jsonb('lines_snapshot').$type<Record<string, unknown>[]>().notNull(),
    totalsSnapshot: jsonb('totals_snapshot').$type<Record<string, unknown>>().notNull(),
    legalMentions: text('legal_mentions').notNull(),
    storageKey: text('storage_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'commercial_docs_type_chk',
      sql`${t.type} IN ('order_receipt','invoice','credit_note','delivery_slip')`,
    ),
    check(
      'commercial_docs_invoice_ninea_chk',
      sql`${t.type} <> 'invoice' OR (${t.sellerSnapshot} ? 'ninea' AND ${t.sellerSnapshot} ->> 'ninea' <> '')`,
    ),
    check(
      'commercial_docs_credit_note_ninea_chk',
      sql`${t.type} <> 'credit_note' OR (${t.sellerSnapshot} ? 'ninea' AND ${t.sellerSnapshot} ->> 'ninea' <> '')`,
    ),
  ],
)

// ===== ÉVÉNEMENTS / NOTIFICATIONS / TÂCHES / RATE LIMIT =====

export const outboxEvents = commerceSchema.table(
  'outbox_events',
  {
    id: uuid('id').primaryKey(),
    eventType: text('event_type').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: smallint('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    check('outbox_status_chk', sql`${t.status} IN ('pending','processing','done','dead')`),
    index('outbox_status_next_attempt_idx').on(t.status, t.nextAttemptAt),
  ],
)

export const notifications = commerceSchema.table(
  'notifications',
  {
    id: uuid('id').primaryKey(),
    channel: text('channel').notNull(),
    templateKey: text('template_key').notNull(),
    locale: text('locale').notNull(),
    recipient: text('recipient').notNull(),
    orderId: uuid('order_id'),
    status: text('status').notNull(),
    provider: text('provider').notNull(),
    providerMessageId: text('provider_message_id'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    check('notifications_channel_chk', sql`${t.channel} IN ('email','whatsapp','sms')`),
    check('notifications_status_chk', sql`${t.status} IN ('queued','sent','failed','skipped')`),
  ],
)

export const scheduledJobRuns = commerceSchema.table(
  'scheduled_job_runs',
  {
    id: uuid('id').primaryKey(),
    jobName: text('job_name').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: text('status').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>(),
  },
  (t) => [check('scheduled_job_runs_status_chk', sql`${t.status} IN ('running','ok','error')`)],
)

export const rateLimitBuckets = commerceSchema.table('rate_limit_buckets', {
  key: text('key').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer('count').notNull(),
})

// ===== ASSISTANT IA =====

export const chatSessions = commerceSchema.table('chat_sessions', {
  id: uuid('id').primaryKey(),
  customerUserId: text('customer_user_id'),
  cartId: uuid('cart_id'),
  locale: text('locale').notNull(),
  ipHash: text('ip_hash').notNull(),
  turnstileVerifiedAt: timestamp('turnstile_verified_at', { withTimezone: true }).notNull(),
  messageCount: integer('message_count').notNull().default(0),
  tokensIn: integer('tokens_in').notNull().default(0),
  tokensOut: integer('tokens_out').notNull().default(0),
  flagged: boolean('flagged').notNull().default(false),
  flaggedReason: text('flagged_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull(),
})

export const chatMessages = commerceSchema.table(
  'chat_messages',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => chatSessions.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    contentRedacted: text('content_redacted').notNull(),
    intent: text('intent'),
    toolCalls: jsonb('tool_calls').$type<Record<string, unknown>[]>(),
    validatorResult: text('validator_result'),
    latencyMs: integer('latency_ms'),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('chat_messages_role_chk', sql`${t.role} IN ('user','assistant','tool')`),
    check(
      'chat_messages_validator_chk',
      sql`${t.validatorResult} IS NULL OR ${t.validatorResult} IN ('pass','repaired','fallback')`,
    ),
  ],
)

export const assistantUsageDaily = commerceSchema.table('assistant_usage_daily', {
  day: date('day').primaryKey(),
  tokensIn: bigint('tokens_in', { mode: 'number' }).notNull().default(0),
  tokensOut: bigint('tokens_out', { mode: 'number' }).notNull().default(0),
  requests: integer('requests').notNull().default(0),
  fallbacks: integer('fallbacks').notNull().default(0),
})

// ===== AUDIT =====

export const auditLog = commerceSchema.table('audit_log', {
  id: uuid('id').primaryKey(),
  actorType: text('actor_type').notNull(),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  diff: jsonb('diff').$type<Record<string, unknown>>(),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
