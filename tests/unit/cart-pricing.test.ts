import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { CartPricingService } from '@/modules/cart'
import type { SellableVariant } from '@/modules/catalog'
import type { DeliveryZone } from '@/modules/fulfillment'
import { Money, uuidv7 } from '@/modules/shared'

const dakarZone: DeliveryZone = {
  id: 'zone-dkr',
  code: 'DKR',
  name: 'Dakar ville',
  communes: ['Plateau', 'Mermoz–Sacré-Cœur', 'Yoff'],
  fee: Money.of(1000),
  freeShippingThreshold: Money.of(10000),
  etaMinHours: 24,
  etaMaxHours: 48,
  active: true,
  position: 1,
}

const defaultSettings = {
  maxQtyPerLine: 10,
  maxItemsPerOrder: 20,
  vatRegistered: false,
  vatRateBps: 1800,
  settingsVersion: 'v1',
}

function makeVariant(id: string, priceXof: number, overrides?: Partial<SellableVariant>): SellableVariant {
  return {
    variantId: id,
    productId: uuidv7(),
    sku: `NMP-${id.slice(-4)}`,
    productName: 'Chantilly de karité',
    formatLabel: 'Pot 250 g',
    price: Money.of(priceXof),
    productStatus: 'active',
    variantStatus: 'active',
    ...overrides,
  }
}

describe('T-PRC-01 — CartPricingService (formule normative §8.2)', () => {
  it('respecte exactement les bornes du seuil livraison offerte (9 999 / 10 000 / 10 001 F CFA)', () => {
    const v9999 = makeVariant(uuidv7(), 9999)
    const v10000 = makeVariant(uuidv7(), 10000)
    const v10001 = makeVariant(uuidv7(), 10001)
    const variants = new Map([
      [v9999.variantId, v9999],
      [v10000.variantId, v10000],
      [v10001.variantId, v10001],
    ])

    const q9999 = CartPricingService.quote({
      requestedLines: [{ variantId: v9999.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    expect(q9999.ok).toBe(true)
    if (q9999.ok) {
      expect(q9999.value.shippingFee?.amountXof).toBe(1000)
      expect(q9999.value.freeShippingApplied).toBe(false)
      expect(q9999.value.remainingForFreeShipping?.amountXof).toBe(1)
      expect(q9999.value.total.amountXof).toBe(10999)
    }

    const q10000 = CartPricingService.quote({
      requestedLines: [{ variantId: v10000.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    expect(q10000.ok).toBe(true)
    if (q10000.ok) {
      expect(q10000.value.shippingFee?.amountXof).toBe(0)
      expect(q10000.value.freeShippingApplied).toBe(true)
      expect(q10000.value.total.amountXof).toBe(10000)
    }

    const q10001 = CartPricingService.quote({
      requestedLines: [{ variantId: v10001.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    expect(q10001.ok).toBe(true)
    if (q10001.ok) {
      expect(q10001.value.shippingFee?.amountXof).toBe(0)
      expect(q10001.value.freeShippingApplied).toBe(true)
      expect(q10001.value.total.amountXof).toBe(10001)
    }
  })

  it('calcule taxIncluded à 0 sans TVA et arrondit au demi supérieur avec TVA 18 %', () => {
    const v = makeVariant(uuidv7(), 6000)
    const variants = new Map([[v.variantId, v]])

    const withoutVat = CartPricingService.quote({
      requestedLines: [{ variantId: v.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: { ...defaultSettings, vatRegistered: false },
    })
    expect(withoutVat.ok && withoutVat.value.taxIncluded.amountXof).toBe(0)

    const withVat = CartPricingService.quote({
      requestedLines: [{ variantId: v.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: { ...defaultSettings, vatRegistered: true, vatRateBps: 1800 },
    })
    expect(withVat.ok).toBe(true)
    if (withVat.ok) {
      // round_half_up(6000*1800/11800) = 915 ; round_half_up(1000*1800/11800) = 153 => 1068
      expect(withVat.value.taxIncluded.amountXof).toBe(1068)
      expect(withVat.value.total.amountXof).toBe(7000)
    }
  })

  it('produit un quoteHash déterministe indépendant de l’ordre des lignes', () => {
    const v1 = makeVariant('00000000-0000-7000-8000-000000000001', 5000)
    const v2 = makeVariant('00000000-0000-7000-8000-000000000002', 6000)
    const variants = new Map([
      [v1.variantId, v1],
      [v2.variantId, v2],
    ])

    const a = CartPricingService.quote({
      requestedLines: [
        { variantId: v1.variantId, quantity: 1 },
        { variantId: v2.variantId, quantity: 2 },
      ],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    const b = CartPricingService.quote({
      requestedLines: [
        { variantId: v2.variantId, quantity: 2 },
        { variantId: v1.variantId, quantity: 1 },
      ],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })

    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) {
      expect(a.value.quoteHash).toBe(b.value.quoteHash)
    }
  })

  it('rejette les produits en brouillon/archivés et les dépassements BR-CMD-05', () => {
    const draftVar = makeVariant(uuidv7(), 5000, { productStatus: 'draft' })
    const activeVar = makeVariant(uuidv7(), 5000)
    const variants = new Map([
      [draftVar.variantId, draftVar],
      [activeVar.variantId, activeVar],
    ])

    const draftRes = CartPricingService.quote({
      requestedLines: [{ variantId: draftVar.variantId, quantity: 1 }],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    expect(draftRes.ok).toBe(false)
    if (!draftRes.ok) expect(draftRes.error.code).toBe('PRODUCT_UNAVAILABLE')

    const tooManyLine = CartPricingService.quote({
      requestedLines: [{ variantId: activeVar.variantId, quantity: 11 }],
      variantsById: variants,
      zone: dakarZone,
      settings: defaultSettings,
    })
    expect(tooManyLine.ok).toBe(false)
    if (!tooManyLine.ok) expect(tooManyLine.error.code).toBe('VALIDATION_ERROR')
  })

  it('vérifie les propriétés invariantes sur des paniers aléatoires (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 500, max: 25000 }),
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 500, max: 25000 }),
        fc.integer({ min: 1, max: 10 }),
        (p1, q1, p2, q2) => {
          const v1 = makeVariant('00000000-0000-7000-8000-000000000011', p1)
          const v2 = makeVariant('00000000-0000-7000-8000-000000000022', p2)
          const res = CartPricingService.quote({
            requestedLines: [
              { variantId: v1.variantId, quantity: q1 },
              { variantId: v2.variantId, quantity: q2 },
            ],
            variantsById: new Map([
              [v1.variantId, v1],
              [v2.variantId, v2],
            ]),
            zone: dakarZone,
            settings: defaultSettings,
          })

          expect(res.ok).toBe(true)
          if (res.ok) {
            const expectedSubtotal = p1 * q1 + p2 * q2
            const expectedShipping = expectedSubtotal >= 10000 ? 0 : 1000
            expect(res.value.subtotal.amountXof).toBe(expectedSubtotal)
            expect(res.value.shippingFee?.amountXof).toBe(expectedShipping)
            expect(res.value.total.amountXof).toBe(
              res.value.subtotal.amountXof -
                res.value.discount.amountXof +
                (res.value.shippingFee?.amountXof ?? 0),
            )
          }
        },
      ),
    )
  })
})
