import { and, desc, eq, sql } from 'drizzle-orm'
import type {
  CreatePromotionInput,
  DiscountType,
  PromotionRecord,
  PromotionRepository,
} from '@/modules/promotions'
import { domainError, err, ok, type DomainError, type Result, type TransactionContext } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { promotionRedemptions, promotions } from '../schema'
import { unwrapDrizzleTx } from '../unit-of-work'

function mapRow(row: typeof promotions.$inferSelect): PromotionRecord {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    discountType: row.discountType as DiscountType,
    discountValue: row.discountValue,
    minSubtotalXof: row.minSubtotalXof,
    maxDiscountXof: row.maxDiscountXof ?? null,
    usageLimit: row.usageLimit ?? null,
    usageCount: row.usageCount,
    perCustomerLimit: row.perCustomerLimit,
    startsAt: row.startsAt ?? null,
    endsAt: row.endsAt ?? null,
    active: row.active,
    createdByAdminId: row.createdByAdminId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export class DrizzlePromotionRepository implements PromotionRepository {
  constructor(private readonly db: CommerceDb) {}

  public async findByCode(code: string): Promise<PromotionRecord | null> {
    const [row] = await this.db
      .select()
      .from(promotions)
      .where(eq(promotions.code, code))
      .limit(1)
    return row ? mapRow(row) : null
  }

  public async findById(id: string): Promise<PromotionRecord | null> {
    const [row] = await this.db.select().from(promotions).where(eq(promotions.id, id)).limit(1)
    return row ? mapRow(row) : null
  }

  public async listAll(): Promise<PromotionRecord[]> {
    const rows = await this.db.select().from(promotions).orderBy(desc(promotions.createdAt))
    return rows.map(mapRow)
  }

  public async create(input: CreatePromotionInput): Promise<Result<PromotionRecord, DomainError>> {
    try {
      const [row] = await this.db
        .insert(promotions)
        .values({
          id: input.id,
          code: input.code,
          label: input.label,
          discountType: input.discountType,
          discountValue: input.discountValue,
          minSubtotalXof: input.minSubtotalXof,
          maxDiscountXof: input.maxDiscountXof,
          usageLimit: input.usageLimit,
          usageCount: 0,
          perCustomerLimit: input.perCustomerLimit,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          active: input.active,
          createdByAdminId: input.createdByAdminId,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning()
      return ok(mapRow(row!))
    } catch (error) {
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ??
        (error as { cause?: { code?: string } })?.cause?.code
      if (pgCode === '23505') {
        return err(domainError('CONFLICT', `Le code promo ${input.code} existe déjà.`))
      }
      throw error
    }
  }

  public async setActive(
    id: string,
    active: boolean,
    now: Date,
  ): Promise<Result<PromotionRecord, DomainError>> {
    const [row] = await this.db
      .update(promotions)
      .set({ active, updatedAt: now })
      .where(eq(promotions.id, id))
      .returning()
    if (!row) {
      return err(domainError('NOT_FOUND', 'Code promo introuvable.'))
    }
    return ok(mapRow(row))
  }

  public async countRedemptionsByPhone(
    promotionId: string,
    buyerPhoneE164: string,
  ): Promise<number> {
    const res = await this.db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM commerce.promotion_redemptions
       WHERE promotion_id = ${promotionId}
         AND buyer_phone_e164 = ${buyerPhoneE164}
    `)
    return res.rows[0]?.count ?? 0
  }

  public async countRedemptionsByPhoneInTx(
    txCtx: TransactionContext,
    promotionId: string,
    buyerPhoneE164: string,
  ): Promise<number> {
    const tx = unwrapDrizzleTx(txCtx)
    const res = await tx.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM commerce.promotion_redemptions
       WHERE promotion_id = ${promotionId}
         AND buyer_phone_e164 = ${buyerPhoneE164}
    `)
    return res.rows[0]?.count ?? 0
  }

  public async redeemInTx(
    txCtx: TransactionContext,
    input: {
      readonly redemptionId: string
      readonly promotionId: string
      readonly orderId: string
      readonly buyerPhoneE164: string
      readonly customerUserId: string | null
      readonly discountXof: number
      readonly now: Date
    },
  ): Promise<Result<void, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const updated = await tx.execute<{ id: string }>(sql`
      UPDATE commerce.promotions
         SET usage_count = usage_count + 1,
             updated_at = ${input.now}
       WHERE id = ${input.promotionId}
         AND active = true
         AND (starts_at IS NULL OR starts_at <= ${input.now})
         AND (ends_at IS NULL OR ends_at >= ${input.now})
         AND (usage_limit IS NULL OR usage_count < usage_limit)
      RETURNING id
    `)

    if (!updated.rows[0]) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          "Ce code avantage n'est plus disponible ou a atteint sa limite d'utilisation.",
        ),
      )
    }

    await tx.insert(promotionRedemptions).values({
      id: input.redemptionId,
      promotionId: input.promotionId,
      orderId: input.orderId,
      buyerPhoneE164: input.buyerPhoneE164,
      customerUserId: input.customerUserId,
      discountXof: input.discountXof,
      createdAt: input.now,
    })

    return ok(undefined)
  }

  public async releaseRedemptionByOrderInTx(
    txCtx: TransactionContext,
    orderId: string,
    now: Date,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    const deleted = await tx
      .delete(promotionRedemptions)
      .where(and(eq(promotionRedemptions.orderId, orderId)))
      .returning()

    const redemption = deleted[0]
    if (!redemption) return

    await tx.execute(sql`
      UPDATE commerce.promotions
         SET usage_count = GREATEST(0, usage_count - 1),
             updated_at = ${now}
       WHERE id = ${redemption.promotionId}
    `)
  }
}
