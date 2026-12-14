import { createHash } from 'node:crypto'
import type { SellableVariant } from '@/modules/catalog'
import type { DeliveryZone } from '@/modules/fulfillment'
import { domainError, err, Money, ok, type DomainError, type Result } from '@/modules/shared'

export interface QuoteLineInput {
  readonly variantId: string
  readonly quantity: number
}

export interface PricingSettings {
  readonly maxQtyPerLine: number
  readonly maxItemsPerOrder: number
  readonly vatRegistered: boolean
  readonly vatRateBps: number
  readonly settingsVersion?: string
}

export interface PricedLine {
  readonly variantId: string
  readonly productId: string
  readonly sku: string
  readonly productName: string
  readonly formatLabel: string
  readonly unitPrice: Money
  readonly quantity: number
  readonly lineTotal: Money
}

export interface QuotePromotionInput {
  readonly code: string
  readonly discountType: 'percentage_bps' | 'fixed_xof'
  readonly discountValue: number
  readonly minSubtotalXof: number
  readonly maxDiscountXof: number | null
}

export interface CartQuote {
  readonly lines: ReadonlyArray<PricedLine>
  readonly subtotal: Money
  readonly discount: Money
  readonly promoCode?: string | null
  readonly shippingFee: Money | null
  readonly freeShippingApplied: boolean
  readonly remainingForFreeShipping: Money | null
  readonly taxIncluded: Money
  readonly total: Money
  readonly zoneId: string | null
  readonly zoneCode: string | null
  readonly quoteHash: string
}

function roundHalfUpDiv(numerator: number, denominator: number): number {
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator)
}

/**
 * Calcul pur et déterministe du panier côté serveur (§8.1 & §8.2, R1, R4).
 */
export class CartPricingService {
  public static quote(input: {
    readonly requestedLines: ReadonlyArray<QuoteLineInput>
    readonly variantsById: ReadonlyMap<string, SellableVariant>
    readonly zone: DeliveryZone | null
    readonly settings: PricingSettings
    readonly promotion?: QuotePromotionInput | null
  }): Result<CartQuote, DomainError> {
    const { requestedLines, variantsById, zone, settings, promotion = null } = input

    if (requestedLines.length === 0) {
      return err(domainError('VALIDATION_ERROR', 'Le panier est vide.'))
    }

    // Agrège d'éventuelles lignes dupliquées sur le même variantId
    const mergedQuantities = new Map<string, number>()
    for (const line of requestedLines) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
        return err(
          domainError('VALIDATION_ERROR', 'La quantité doit être un entier positif.', {
            variantId: line.variantId,
            quantity: line.quantity,
          }),
        )
      }
      mergedQuantities.set(line.variantId, (mergedQuantities.get(line.variantId) ?? 0) + line.quantity)
    }

    let totalItemsCount = 0
    const pricedLines: PricedLine[] = []

    const sortedVariantIds = Array.from(mergedQuantities.keys()).sort((a, b) => a.localeCompare(b))
    for (const variantId of sortedVariantIds) {
      const quantity = mergedQuantities.get(variantId) ?? 0
      if (quantity > settings.maxQtyPerLine) {
        return err(
          domainError(
            'VALIDATION_ERROR',
            `Maximum ${settings.maxQtyPerLine} unités autorisées par article.`,
            { variantId, maxQtyPerLine: settings.maxQtyPerLine },
          ),
        )
      }
      totalItemsCount += quantity
      if (totalItemsCount > settings.maxItemsPerOrder) {
        return err(
          domainError(
            'VALIDATION_ERROR',
            `Maximum ${settings.maxItemsPerOrder} articles autorisés par commande.`,
            { maxItemsPerOrder: settings.maxItemsPerOrder },
          ),
        )
      }

      const variant = variantsById.get(variantId)
      if (!variant || variant.productStatus !== 'active' || variant.variantStatus !== 'active') {
        return err(
          domainError('PRODUCT_UNAVAILABLE', "Un article de votre panier n'est plus disponible.", {
            variantId,
          }),
        )
      }

      const lineTotal = variant.price.multiply(quantity)
      pricedLines.push({
        variantId: variant.variantId,
        productId: variant.productId,
        sku: variant.sku,
        productName: variant.productName,
        formatLabel: variant.formatLabel,
        unitPrice: variant.price,
        quantity,
        lineTotal,
      })
    }

    let subtotal = Money.zero()
    for (const line of pricedLines) {
      subtotal = subtotal.add(line.lineTotal)
    }

    let discountAmount = 0
    if (promotion !== null) {
      if (subtotal.amountXof < promotion.minSubtotalXof) {
        return err(
          domainError(
            'VALIDATION_ERROR',
            `Ce code avantage s'applique à partir de ${promotion.minSubtotalXof} F CFA d'achats.`,
            { minSubtotalXof: promotion.minSubtotalXof },
          ),
        )
      }
      const rawDiscount =
        promotion.discountType === 'percentage_bps'
          ? roundHalfUpDiv(subtotal.amountXof * promotion.discountValue, 10_000)
          : promotion.discountValue
      const capped =
        promotion.maxDiscountXof !== null
          ? Math.min(rawDiscount, promotion.maxDiscountXof)
          : rawDiscount
      discountAmount = Math.max(0, Math.min(capped, subtotal.amountXof))
    }

    const discount = Money.of(discountAmount)
    const thresholdBase = subtotal.subtract(discount)

    let shippingFee: Money | null = null
    let freeShippingApplied = false
    let remainingForFreeShipping: Money | null = null

    if (zone !== null) {
      if (!zone.active || zone.fee === null) {
        return err(
          domainError('ZONE_NOT_SERVED', "La zone de livraison sélectionnée n'est pas active.", {
            zoneId: zone.id,
          }),
        )
      }
      if (
        zone.freeShippingThreshold !== null &&
        thresholdBase.isGreaterThanOrEqual(zone.freeShippingThreshold)
      ) {
        shippingFee = Money.zero()
        freeShippingApplied = true
        remainingForFreeShipping = Money.zero()
      } else {
        shippingFee = zone.fee
        if (zone.freeShippingThreshold !== null) {
          remainingForFreeShipping = zone.freeShippingThreshold.subtractClamped(thresholdBase)
        }
      }
    }

    const total = shippingFee !== null ? thresholdBase.add(shippingFee) : thresholdBase

    let taxIncludedAmount = 0
    if (settings.vatRegistered && settings.vatRateBps > 0) {
      const denom = 10_000 + settings.vatRateBps
      if (discountAmount > 0) {
        taxIncludedAmount += roundHalfUpDiv(thresholdBase.amountXof * settings.vatRateBps, denom)
      } else {
        for (const line of pricedLines) {
          taxIncludedAmount += roundHalfUpDiv(line.lineTotal.amountXof * settings.vatRateBps, denom)
        }
      }
      if (shippingFee !== null && shippingFee.amountXof > 0) {
        taxIncludedAmount += roundHalfUpDiv(shippingFee.amountXof * settings.vatRateBps, denom)
      }
    }

    const canonicalPayload = JSON.stringify({
      lines: pricedLines.map((l) => ({
        q: l.quantity,
        u: l.unitPrice.amountXof,
        v: l.variantId,
      })),
      zoneId: zone?.id ?? null,
      fee: shippingFee?.amountXof ?? null,
      threshold: zone?.freeShippingThreshold?.amountXof ?? null,
      ver: settings.settingsVersion ?? 'v1',
      ...(promotion && discountAmount > 0
        ? { promo: promotion.code, disc: discountAmount }
        : {}),
    })

    const quoteHash = createHash('sha256').update(canonicalPayload).digest('hex')

    return ok({
      lines: pricedLines,
      subtotal,
      discount,
      promoCode: promotion && discountAmount > 0 ? promotion.code : null,
      shippingFee,
      freeShippingApplied,
      remainingForFreeShipping,
      taxIncluded: Money.of(taxIncludedAmount),
      total,
      zoneId: zone?.id ?? null,
      zoneCode: zone?.code ?? null,
      quoteHash,
    })
  }
}
