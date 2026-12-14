import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'

export type DiscountType = 'percentage_bps' | 'fixed_xof'

export interface PromotionRecord {
  readonly id: string
  readonly code: string
  readonly label: string
  readonly discountType: DiscountType
  readonly discountValue: number
  readonly minSubtotalXof: number
  readonly maxDiscountXof: number | null
  readonly usageLimit: number | null
  readonly usageCount: number
  readonly perCustomerLimit: number
  readonly startsAt: Date | null
  readonly endsAt: Date | null
  readonly active: boolean
  readonly createdByAdminId: string
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface AppliedPromotionRule {
  readonly id?: string
  readonly code: string
  readonly label?: string
  readonly discountType: DiscountType
  readonly discountValue: number
  readonly minSubtotalXof: number
  readonly maxDiscountXof: number | null
}

export function normalizePromoCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '')
}

export function isValidPromoCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{3,24}$/.test(code)
}

export function validatePromotionEligibility(
  promo: PromotionRecord,
  ctx: {
    readonly now: Date
    readonly subtotalXof: number
    readonly customerRedemptionsCount: number
  },
): Result<AppliedPromotionRule, DomainError> {
  if (!promo.active) {
    return err(domainError('VALIDATION_ERROR', "Ce code avantage n'est plus actif."))
  }
  if (promo.startsAt && promo.startsAt.getTime() > ctx.now.getTime()) {
    return err(domainError('VALIDATION_ERROR', "Ce code avantage n'est pas encore actif."))
  }
  if (promo.endsAt && promo.endsAt.getTime() < ctx.now.getTime()) {
    return err(domainError('VALIDATION_ERROR', 'Ce code avantage a expiré.'))
  }
  if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
    return err(
      domainError('VALIDATION_ERROR', "Ce code avantage a atteint sa limite d'utilisation."),
    )
  }
  if (ctx.customerRedemptionsCount >= promo.perCustomerLimit) {
    return err(
      domainError('VALIDATION_ERROR', 'Vous avez déjà utilisé ce code avantage.'),
    )
  }
  if (ctx.subtotalXof < promo.minSubtotalXof) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        `Ce code avantage s'applique à partir de ${promo.minSubtotalXof} F CFA d'achats.`,
        { minSubtotalXof: promo.minSubtotalXof },
      ),
    )
  }

  return ok({
    id: promo.id,
    code: promo.code,
    label: promo.label,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    minSubtotalXof: promo.minSubtotalXof,
    maxDiscountXof: promo.maxDiscountXof,
  })
}
