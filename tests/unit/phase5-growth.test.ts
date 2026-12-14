import { describe, expect, it } from 'vitest'
import { CartPricingService } from '@/modules/cart'
import type { SellableVariant } from '@/modules/catalog'
import type { DeliveryZone } from '@/modules/fulfillment'
import { isFormalBillingActive, type SellerLegalSnapshot } from '@/modules/legal'
import {
  isValidPromoCodeFormat,
  normalizePromoCode,
  validatePromotionEligibility,
  type PromotionRecord,
} from '@/modules/promotions'
import { formatReviewerDisplayName } from '@/modules/reviews'
import { containsProhibitedMedicalClaim, Money } from '@/modules/shared'

const dakarZone: DeliveryZone = {
  id: 'z-dkr',
  code: 'DKR',
  name: 'Dakar ville',
  communes: ['Plateau'],
  fee: Money.of(1000),
  freeShippingThreshold: Money.of(10000),
  etaMinHours: 24,
  etaMaxHours: 48,
  active: true,
  position: 1,
}

const variantA: SellableVariant = {
  variantId: '01950000-0000-7000-8000-000000000001',
  productId: '01950000-0000-7000-8000-000000000010',
  sku: 'NMP-CKC-250',
  productName: 'Chantilly karité, cacao & coco',
  formatLabel: 'Bocal 250 g',
  price: Money.of(6000),
  productStatus: 'active',
  variantStatus: 'active',
}

describe('Phase 5 — Formalisation juridique, Promotions XOF & Garde avis cosmétiques', () => {
  describe('isFormalBillingActive (§13.2)', () => {
    const baseSeller: SellerLegalSnapshot = {
      legalStatus: 'sarl',
      tradeName: "Namp'lee",
      legalName: "Namp'lee Cosmétiques SARL",
      responsiblePersonName: 'Aminata Ndiaye',
      city: 'Dakar',
      country: 'SN',
      phones: ['+221760210000'],
      rccm: 'SN-DKR-2026-B-12345',
      ninea: '009876543-2G3',
      vatRegistered: true,
      vatRateBps: 1800,
      effectiveFrom: '2026-06-01T00:00:00.000Z',
    }

    it('désactive la facturation fiscale en individual_unregistered ou sans NINEA/RCCM ou avant effectiveFrom', () => {
      const afterEff = new Date('2026-12-14T10:00:00.000Z')
      const beforeEff = new Date('2026-05-15T10:00:00.000Z')

      expect(isFormalBillingActive(baseSeller, afterEff)).toBe(true)
      expect(isFormalBillingActive(baseSeller, beforeEff)).toBe(false)
      expect(
        isFormalBillingActive({ ...baseSeller, legalStatus: 'individual_unregistered' }, afterEff),
      ).toBe(false)
      expect(isFormalBillingActive({ ...baseSeller, ninea: '' }, afterEff)).toBe(false)
      expect(isFormalBillingActive({ ...baseSeller, rccm: null }, afterEff)).toBe(false)
    })
  })

  describe('CartPricingService avec codes promo (R1, R4 & ADR-006)', () => {
    const variantsById = new Map([[variantA.variantId, variantA]])

    it('calcule une remise pourcentage plafonnée en entier XOF, met à jour quoteHash et ajuste la TVA incluse', () => {
      const settings = {
        maxQtyPerLine: 10,
        maxItemsPerOrder: 20,
        vatRegistered: true,
        vatRateBps: 1800,
      }

      const withoutPromo = CartPricingService.quote({
        requestedLines: [{ variantId: variantA.variantId, quantity: 2 }],
        variantsById,
        zone: dakarZone,
        settings,
      })
      expect(withoutPromo.ok).toBe(true)
      if (!withoutPromo.ok) return
      expect(withoutPromo.value.subtotal.amountXof).toBe(12000)
      expect(withoutPromo.value.discount.amountXof).toBe(0)
      expect(withoutPromo.value.shippingFee?.amountXof).toBe(0)

      // 20% de 12 000 = 2 400 mais plafonné à 1 500 -> base nette 10 500 (>= 10 000 livraison offerte)
      const withPromo = CartPricingService.quote({
        requestedLines: [{ variantId: variantA.variantId, quantity: 2 }],
        variantsById,
        zone: dakarZone,
        settings,
        promotion: {
          code: 'KORITE20',
          discountType: 'percentage_bps',
          discountValue: 2000,
          minSubtotalXof: 5000,
          maxDiscountXof: 1500,
        },
      })
      expect(withPromo.ok).toBe(true)
      if (!withPromo.ok) return
      expect(withPromo.value.discount.amountXof).toBe(1500)
      expect(withPromo.value.total.amountXof).toBe(10500)
      expect(withPromo.value.promoCode).toBe('KORITE20')
      expect(withPromo.value.quoteHash).not.toBe(withoutPromo.value.quoteHash)
      expect(withPromo.value.taxIncluded.amountXof).toBeLessThan(
        withoutPromo.value.taxIncluded.amountXof,
      )
    })

    it('rejette un code promo si le sous-total est inférieur au plancher', () => {
      const res = CartPricingService.quote({
        requestedLines: [{ variantId: variantA.variantId, quantity: 1 }],
        variantsById,
        zone: dakarZone,
        settings: { maxQtyPerLine: 10, maxItemsPerOrder: 20, vatRegistered: false, vatRateBps: 0 },
        promotion: {
          code: 'GRANDPANIER',
          discountType: 'fixed_xof',
          discountValue: 2000,
          minSubtotalXof: 10000,
          maxDiscountXof: null,
        },
      })
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_ERROR')
    })

    it('normalise et valide les règles d’éligibilité d’une promotion', () => {
      expect(normalizePromoCode('  tabaski_26 ')).toBe('TABASKI_26')
      expect(isValidPromoCodeFormat('TABASKI_26')).toBe(true)
      expect(isValidPromoCodeFormat('ab')).toBe(false)

      const promo: PromotionRecord = {
        id: 'p1',
        code: 'BIENVENUE10',
        label: 'Bienvenue -10%',
        discountType: 'percentage_bps',
        discountValue: 1000,
        minSubtotalXof: 5000,
        maxDiscountXof: null,
        usageLimit: 10,
        usageCount: 10,
        perCustomerLimit: 1,
        startsAt: null,
        endsAt: null,
        active: true,
        createdByAdminId: 'admin-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      }
      const exhausted = validatePromotionEligibility(promo, {
        now: new Date(),
        subtotalXof: 6000,
        customerRedemptionsCount: 0,
      })
      expect(exhausted.ok).toBe(false)
    })
  })

  describe('Avis clients vérifiés & garde allégations médicales (§13.1)', () => {
    it('formate le nom public sans divulguer le nom complet et bloque les allégations thérapeutiques', () => {
      expect(formatReviewerDisplayName('Mariama Sarr')).toBe('Mariama S.')
      expect(formatReviewerDisplayName('Awa')).toBe('Awa')
      expect(containsProhibitedMedicalClaim('Super chantilly fondante qui hydrate bien !')).toBe(
        false,
      )
      expect(containsProhibitedMedicalClaim("Cette crème guérit l'eczéma en 3 jours.")).toBe(true)
      expect(containsProhibitedMedicalClaim('Traite le psoriasis et les infections')).toBe(true)
    })
  })
})
