import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { commerceSchema, orders } from './commerce-orders'

// ===== PROMOTIONS (PHASE 5) =====

export const promotions = commerceSchema.table(
  'promotions',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull().unique(),
    label: text('label').notNull(),
    discountType: text('discount_type').notNull(),
    discountValue: integer('discount_value').notNull(),
    minSubtotalXof: integer('min_subtotal_xof').notNull().default(0),
    maxDiscountXof: integer('max_discount_xof'),
    usageLimit: integer('usage_limit'),
    usageCount: integer('usage_count').notNull().default(0),
    perCustomerLimit: integer('per_customer_limit').notNull().default(1),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    active: boolean('active').notNull().default(true),
    createdByAdminId: text('created_by_admin_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('promotions_discount_type_chk', sql`${t.discountType} IN ('percentage_bps','fixed_xof')`),
    check('promotions_discount_value_pos_chk', sql`${t.discountValue} > 0`),
    check(
      'promotions_percentage_max_chk',
      sql`${t.discountType} <> 'percentage_bps' OR ${t.discountValue} <= 10000`,
    ),
    check('promotions_min_subtotal_nonneg_chk', sql`${t.minSubtotalXof} >= 0`),
    check(
      'promotions_max_discount_pos_chk',
      sql`${t.maxDiscountXof} IS NULL OR ${t.maxDiscountXof} > 0`,
    ),
    check('promotions_usage_limit_pos_chk', sql`${t.usageLimit} IS NULL OR ${t.usageLimit} > 0`),
    check('promotions_usage_count_nonneg_chk', sql`${t.usageCount} >= 0`),
    check(
      'promotions_usage_count_lte_limit_chk',
      sql`${t.usageLimit} IS NULL OR ${t.usageCount} <= ${t.usageLimit}`,
    ),
    check('promotions_per_customer_pos_chk', sql`${t.perCustomerLimit} > 0`),
  ],
)

export const promotionRedemptions = commerceSchema.table(
  'promotion_redemptions',
  {
    id: uuid('id').primaryKey(),
    promotionId: uuid('promotion_id')
      .notNull()
      .references(() => promotions.id),
    orderId: uuid('order_id')
      .notNull()
      .unique()
      .references(() => orders.id),
    buyerPhoneE164: text('buyer_phone_e164').notNull(),
    customerUserId: text('customer_user_id'),
    discountXof: integer('discount_xof').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('promotion_redemptions_discount_pos_chk', sql`${t.discountXof} > 0`),
    index('promotion_redemptions_promo_phone_idx').on(t.promotionId, t.buyerPhoneE164),
  ],
)

// ===== AVIS CLIENTS VÉRIFIÉS (PHASE 5) =====

export const productReviews = commerceSchema.table(
  'product_reviews',
  {
    id: uuid('id').primaryKey(),
    productId: uuid('product_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    customerUserId: text('customer_user_id'),
    authorDisplayName: text('author_display_name').notNull(),
    rating: smallint('rating').notNull(),
    title: text('title'),
    comment: text('comment').notNull(),
    status: text('status').notNull().default('pending'),
    moderationNote: text('moderation_note'),
    moderatedByAdminId: text('moderated_by_admin_id'),
    moderatedAt: timestamp('moderated_at', { withTimezone: true }),
    verifiedPurchase: boolean('verified_purchase').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('product_reviews_rating_chk', sql`${t.rating} BETWEEN 1 AND 5`),
    check('product_reviews_title_len_chk', sql`${t.title} IS NULL OR length(${t.title}) <= 120`),
    check('product_reviews_comment_len_chk', sql`length(${t.comment}) BETWEEN 10 AND 800`),
    check('product_reviews_status_chk', sql`${t.status} IN ('pending','published','rejected')`),
    check('product_reviews_verified_chk', sql`${t.verifiedPurchase} = true`),
    uniqueIndex('product_reviews_order_product_uidx').on(t.orderId, t.productId),
    index('product_reviews_product_status_idx').on(t.productId, t.status, t.createdAt),
  ],
)
