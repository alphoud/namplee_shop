import {
  domainError,
  err,
  ok,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Result,
} from '@/modules/shared'
import {
  isValidPromoCodeFormat,
  normalizePromoCode,
  validatePromotionEligibility,
  type AppliedPromotionRule,
  type DiscountType,
  type PromotionRecord,
} from '../domain/promotion-types'
import type { PromotionRepository } from '../ports/promotion-repository'

export class PromotionService {
  constructor(
    private readonly repo: PromotionRepository,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  public async listPromotions(): Promise<PromotionRecord[]> {
    return this.repo.listAll()
  }

  public async createPromotion(input: {
    readonly code: string
    readonly label: string
    readonly discountType: DiscountType
    readonly discountValue: number
    readonly minSubtotalXof?: number
    readonly maxDiscountXof?: number | null
    readonly usageLimit?: number | null
    readonly perCustomerLimit?: number
    readonly startsAt?: Date | null
    readonly endsAt?: Date | null
    readonly active?: boolean
    readonly adminId: string
  }): Promise<Result<PromotionRecord, DomainError>> {
    const code = normalizePromoCode(input.code)
    if (!isValidPromoCodeFormat(code)) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Le code promo doit contenir 3 à 24 caractères alphanumériques (A-Z, 0-9, -, _).',
        ),
      )
    }

    const label = input.label.trim()
    if (label.length < 2 || label.length > 120) {
      return err(domainError('VALIDATION_ERROR', 'Le libellé du code promo est obligatoire.'))
    }

    if (!Number.isSafeInteger(input.discountValue) || input.discountValue <= 0) {
      return err(
        domainError('VALIDATION_ERROR', 'La valeur de la remise doit être un entier positif.'),
      )
    }
    if (input.discountType === 'percentage_bps' && input.discountValue > 10_000) {
      return err(
        domainError('VALIDATION_ERROR', 'Une remise en pourcentage ne peut pas dépasser 100 %.'),
      )
    }

    const minSubtotalXof = input.minSubtotalXof ?? 0
    if (!Number.isSafeInteger(minSubtotalXof) || minSubtotalXof < 0) {
      return err(domainError('VALIDATION_ERROR', 'Le minimum de panier est invalide.'))
    }

    if (
      input.maxDiscountXof != null &&
      (!Number.isSafeInteger(input.maxDiscountXof) || input.maxDiscountXof <= 0)
    ) {
      return err(domainError('VALIDATION_ERROR', 'Le plafond de remise est invalide.'))
    }

    if (
      input.usageLimit != null &&
      (!Number.isSafeInteger(input.usageLimit) || input.usageLimit <= 0)
    ) {
      return err(domainError('VALIDATION_ERROR', "La limite globale d'utilisation est invalide."))
    }

    const perCustomerLimit = input.perCustomerLimit ?? 1
    if (!Number.isSafeInteger(perCustomerLimit) || perCustomerLimit <= 0) {
      return err(domainError('VALIDATION_ERROR', 'La limite par acheteur est invalide.'))
    }

    if (input.startsAt && input.endsAt && input.endsAt.getTime() <= input.startsAt.getTime()) {
      return err(
        domainError('VALIDATION_ERROR', 'La date de fin doit être postérieure à la date de début.'),
      )
    }

    return this.repo.create({
      id: this.ids.uuidv7(),
      code,
      label,
      discountType: input.discountType,
      discountValue: input.discountValue,
      minSubtotalXof,
      maxDiscountXof: input.maxDiscountXof ?? null,
      usageLimit: input.usageLimit ?? null,
      perCustomerLimit,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      active: input.active ?? true,
      createdByAdminId: input.adminId,
      now: this.clock.now(),
    })
  }

  public async setPromotionActive(
    id: string,
    active: boolean,
  ): Promise<Result<PromotionRecord, DomainError>> {
    return this.repo.setActive(id, active, this.clock.now())
  }

  public async resolveForQuote(input: {
    readonly code: string
    readonly subtotalXof: number
    readonly buyerPhoneE164?: string | null
  }): Promise<Result<AppliedPromotionRule, DomainError>> {
    const normalized = normalizePromoCode(input.code)
    if (!isValidPromoCodeFormat(normalized)) {
      return err(domainError('VALIDATION_ERROR', 'Code avantage invalide.'))
    }

    const promo = await this.repo.findByCode(normalized)
    if (!promo) {
      return err(domainError('NOT_FOUND', 'Code avantage introuvable.'))
    }

    const customerCount = input.buyerPhoneE164
      ? await this.repo.countRedemptionsByPhone(promo.id, input.buyerPhoneE164)
      : 0

    const eligible = validatePromotionEligibility(promo, {
      now: this.clock.now(),
      subtotalXof: input.subtotalXof,
      customerRedemptionsCount: customerCount,
    })
    if (!eligible.ok) return eligible
    return ok(eligible.value)
  }
}
