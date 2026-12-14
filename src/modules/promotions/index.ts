export {
  isValidPromoCodeFormat,
  normalizePromoCode,
  validatePromotionEligibility,
  type AppliedPromotionRule,
  type DiscountType,
  type PromotionRecord,
} from './domain/promotion-types'
export type { CreatePromotionInput, PromotionRepository } from './ports/promotion-repository'
export { PromotionService } from './application/promotion-service'
