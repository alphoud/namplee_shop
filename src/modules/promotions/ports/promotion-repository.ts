import type { DomainError, Result, TransactionContext } from '@/modules/shared'
import type { DiscountType, PromotionRecord } from '../domain/promotion-types'

export interface CreatePromotionInput {
  readonly id: string
  readonly code: string
  readonly label: string
  readonly discountType: DiscountType
  readonly discountValue: number
  readonly minSubtotalXof: number
  readonly maxDiscountXof: number | null
  readonly usageLimit: number | null
  readonly perCustomerLimit: number
  readonly startsAt: Date | null
  readonly endsAt: Date | null
  readonly active: boolean
  readonly createdByAdminId: string
  readonly now: Date
}

export interface PromotionRepository {
  findByCode(code: string): Promise<PromotionRecord | null>
  findById(id: string): Promise<PromotionRecord | null>
  listAll(): Promise<PromotionRecord[]>
  create(input: CreatePromotionInput): Promise<Result<PromotionRecord, DomainError>>
  setActive(id: string, active: boolean, now: Date): Promise<Result<PromotionRecord, DomainError>>
  countRedemptionsByPhone(promotionId: string, buyerPhoneE164: string): Promise<number>
  countRedemptionsByPhoneInTx(
    tx: TransactionContext,
    promotionId: string,
    buyerPhoneE164: string,
  ): Promise<number>
  redeemInTx(
    tx: TransactionContext,
    input: {
      readonly redemptionId: string
      readonly promotionId: string
      readonly orderId: string
      readonly buyerPhoneE164: string
      readonly customerUserId: string | null
      readonly discountXof: number
      readonly now: Date
    },
  ): Promise<Result<void, DomainError>>
  releaseRedemptionByOrderInTx(tx: TransactionContext, orderId: string, now: Date): Promise<void>
}
