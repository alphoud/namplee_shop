import { describe, expect, it } from 'vitest'
import { CartPricingService } from '@/modules/cart'
import type { CatalogReader, SellableVariant } from '@/modules/catalog'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import type { InventoryRepository } from '@/modules/inventory'
import { CommercialDocumentService, type DocumentOrderInput } from '@/modules/legal'
import { DEFAULT_TEMPLATES_FR, renderMessageTemplate } from '@/modules/notifications'
import {
  ALLOWED_ORDER_TRANSITIONS,
  buildWhatsAppConfirmationUrl,
  deriveOrderPaymentStatus,
  generateConfirmationCredentials,
  PlaceOrderService,
  validateOrderTransition,
  verifyHashConstantTime,
  type OrderRepository,
  type OrderStatus,
  type OrderTransitionContext,
  type OrderTransitionState,
} from '@/modules/orders'
import {
  DefaultIdGenerator,
  Money,
  type BotVerifier,
  type Clock,
  type RateLimiter,
  type UnitOfWork,
} from '@/modules/shared'

const ALL_STATUSES: ReadonlyArray<OrderStatus> = [
  'pending_confirmation',
  'confirmed',
  'preparing',
  'ready_for_dispatch',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'cancelled',
  'returned',
]

const NOW = new Date('2026-12-08T12:00:00.000Z')

function validStateAndContextFor(
  from: OrderStatus,
  to: OrderStatus,
): { state: OrderTransitionState; ctx: OrderTransitionContext } {
  const baseState: OrderTransitionState = {
    status: from,
    buyerConfirmedAt: from === 'pending_confirmation' ? null : NOW,
    recipientConfirmedAt: NOW,
    paymentTiming: 'on_delivery',
    paymentStatus: 'paid',
  }

  const ctx: OrderTransitionContext = {
    buyerConfirmedAt: to === 'confirmed' ? NOW : undefined,
    recipientConfirmedAt: to === 'out_for_delivery' ? NOW : undefined,
    paymentStatus: to === 'delivered' ? 'paid' : undefined,
    cancelReason: to === 'cancelled' ? 'buyer_request' : undefined,
    activeShipmentStatus:
      to === 'out_for_delivery'
        ? 'assigned'
        : to === 'delivered'
          ? 'delivered'
          : to === 'delivery_failed'
            ? 'failed'
            : undefined,
    shipmentFailureReason: to === 'delivery_failed' ? 'recipient_absent' : undefined,
    hasNewShipmentAttempt:
      from === 'delivery_failed' && to === 'ready_for_dispatch' ? true : undefined,
  }

  return { state: baseState, ctx }
}

describe('Machine à états commande — matrice exhaustive §7.1 (T-ORD-06)', () => {
  it('autorise strictement les transitions de la matrice et rejette toutes les autres', () => {
    for (const from of ALL_STATUSES) {
      const allowedTargets = ALLOWED_ORDER_TRANSITIONS[from]
      for (const to of ALL_STATUSES) {
        const { state, ctx } = validStateAndContextFor(from, to)
        const res = validateOrderTransition(state, to, ctx)
        if (allowedTargets.includes(to)) {
          expect(res.ok, `transition ${from} -> ${to} doit réussir`).toBe(true)
        } else {
          expect(res.ok, `transition ${from} -> ${to} doit échouer`).toBe(false)
          if (!res.ok) {
            expect(res.error.code).toBe('INVALID_TRANSITION')
          }
        }
      }
    }
  })

  it('applique les gardes métier obligatoires (BR-CNF-02, BR-CNF-03, BR-CNF-04, motifs)', () => {
    // BR-CNF-02 : confirmation acheteur obligatoire pour passer en confirmed
    const noBuyerConf = validateOrderTransition(
      {
        status: 'pending_confirmation',
        buyerConfirmedAt: null,
        recipientConfirmedAt: null,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'confirmed',
    )
    expect(noBuyerConf.ok).toBe(false)
    if (!noBuyerConf.ok) expect(noBuyerConf.error.code).toBe('INVALID_TRANSITION')

    // Motif obligatoire pour annulation
    const noCancelReason = validateOrderTransition(
      {
        status: 'confirmed',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'cancelled',
    )
    expect(noCancelReason.ok).toBe(false)

    // BR-CNF-03 : destinataire joint obligatoire avant out_for_delivery
    const noRecipientConf = validateOrderTransition(
      {
        status: 'ready_for_dispatch',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: null,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'out_for_delivery',
      { activeShipmentStatus: 'assigned' },
    )
    expect(noRecipientConf.ok).toBe(false)
    if (!noRecipientConf.ok) expect(noRecipientConf.error.code).toBe('INVALID_TRANSITION')

    // BR-CNF-04 : commande before_dispatch doit être payée avant départ
    const unpaidPrepaid = validateOrderTransition(
      {
        status: 'ready_for_dispatch',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'before_dispatch',
        paymentStatus: 'unpaid',
      },
      'out_for_delivery',
      { activeShipmentStatus: 'assigned' },
    )
    expect(unpaidPrepaid.ok).toBe(false)
    if (!unpaidPrepaid.ok) expect(unpaidPrepaid.error.code).toBe('INVALID_TRANSITION')

    // Expédition assignée obligatoire avant out_for_delivery
    const noShipment = validateOrderTransition(
      {
        status: 'ready_for_dispatch',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'out_for_delivery',
      { activeShipmentStatus: 'pending_assignment' },
    )
    expect(noShipment.ok).toBe(false)

    // Règlement obligatoire pour clôturer en delivered
    const unpaidDelivered = validateOrderTransition(
      {
        status: 'out_for_delivery',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'delivered',
      { activeShipmentStatus: 'delivered' },
    )
    expect(unpaidDelivered.ok).toBe(false)

    // Motif obligatoire pour delivery_failed
    const noFailReason = validateOrderTransition(
      {
        status: 'out_for_delivery',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'delivery_failed',
      { activeShipmentStatus: 'failed' },
    )
    expect(noFailReason.ok).toBe(false)

    // Nouvelle tentative requise pour delivery_failed -> ready_for_dispatch
    const noRetryShipment = validateOrderTransition(
      {
        status: 'delivery_failed',
        buyerConfirmedAt: NOW,
        recipientConfirmedAt: NOW,
        paymentTiming: 'on_delivery',
        paymentStatus: 'unpaid',
      },
      'ready_for_dispatch',
      { hasNewShipmentAttempt: false },
    )
    expect(noRetryShipment.ok).toBe(false)
  })
})

describe('deriveOrderPaymentStatus (§7.3)', () => {
  it('dérive correctement unpaid, pending_verification, paid, partially_refunded et refunded', () => {
    expect(
      deriveOrderPaymentStatus({
        totalXof: 6000,
        succeededPaymentsXof: 0,
        succeededRefundsXof: 0,
        hasPendingVerification: false,
      }),
    ).toBe('unpaid')

    expect(
      deriveOrderPaymentStatus({
        totalXof: 6000,
        succeededPaymentsXof: 0,
        succeededRefundsXof: 0,
        hasPendingVerification: true,
      }),
    ).toBe('pending_verification')

    expect(
      deriveOrderPaymentStatus({
        totalXof: 6000,
        succeededPaymentsXof: 6000,
        succeededRefundsXof: 0,
        hasPendingVerification: false,
      }),
    ).toBe('paid')

    expect(
      deriveOrderPaymentStatus({
        totalXof: 6000,
        succeededPaymentsXof: 6000,
        succeededRefundsXof: 2000,
        hasPendingVerification: false,
      }),
    ).toBe('partially_refunded')

    expect(
      deriveOrderPaymentStatus({
        totalXof: 6000,
        succeededPaymentsXof: 6000,
        succeededRefundsXof: 6000,
        hasPendingVerification: false,
      }),
    ).toBe('refunded')
  })
})

describe('Bon de livraison cadeau (BR-CMD-03) & sécurité confirmation', () => {
  const sampleOrder: DocumentOrderInput = {
    id: 'ord-1',
    orderNumber: 'NMP-2026-000042',
    buyerName: 'Aminata Diallo',
    buyerPhoneE164: '+33612345678',
    buyerEmail: 'aminata@example.com',
    recipientName: 'Fatou Ndiaye',
    recipientPhoneE164: '+221771234567',
    deliveryZoneName: 'Dakar ville',
    deliveryCommune: 'Mermoz-Sacré-Cœur',
    deliveryNeighborhood: 'Sacré-Cœur 3',
    deliveryLandmark: 'Près de la boulangerie jaune',
    giftMessage: 'Bon anniversaire maman !',
    hidePricesOnSlip: true,
    isSurprise: true,
    subtotalXof: 11000,
    discountXof: 0,
    shippingFeeXof: 0,
    taxIncludedXof: 0,
    totalXof: 11000,
    items: [
      {
        sku: 'NMP-KAR-8H-STD',
        productName: 'Chantilly de karité aux 8 huiles',
        formatLabel: 'Pot standard',
        unitPriceXof: 5000,
        quantity: 1,
        lineTotalXof: 5000,
      },
      {
        sku: 'NMP-CAC-KAR-STD',
        productName: 'Chantilly de cacao, karité et coco',
        formatLabel: 'Pot standard',
        unitPriceXof: 6000,
        quantity: 1,
        lineTotalXof: 6000,
      },
    ],
  }

  it('masque strictement tous les prix et totaux quand hidePricesOnSlip = true', () => {
    const slip = CommercialDocumentService.buildDeliverySlip(sampleOrder)
    expect(slip.hidePrices).toBe(true)
    expect(slip.totalXof).toBeUndefined()
    expect('totalXof' in slip).toBe(false)
    for (const item of slip.items) {
      expect(item.unitPriceXof).toBeUndefined()
      expect(item.lineTotalXof).toBeUndefined()
      expect('unitPriceXof' in item).toBe(false)
      expect('lineTotalXof' in item).toBe(false)
    }
    expect(slip.giftMessage).toBe('Bon anniversaire maman !')
  })

  it('inclut les prix et le total quand hidePricesOnSlip = false', () => {
    const slip = CommercialDocumentService.buildDeliverySlip({
      ...sampleOrder,
      hidePricesOnSlip: false,
    })
    expect(slip.hidePrices).toBe(false)
    expect(slip.totalXof).toBe(11000)
    expect(slip.items[0]?.unitPriceXof).toBe(5000)
    expect(slip.items[0]?.lineTotalXof).toBe(5000)
  })

  it('vérifie les credentials de confirmation en temps constant et génère le lien wa.me', () => {
    const creds = generateConfirmationCredentials()
    expect(creds.rawCode).toMatch(/^\d{4}$/)
    expect(verifyHashConstantTime(creds.rawToken, creds.tokenHash)).toBe(true)
    expect(verifyHashConstantTime('mauvais-token', creds.tokenHash)).toBe(false)
    expect(verifyHashConstantTime(creds.rawCode, creds.codeHash)).toBe(true)
    expect(verifyHashConstantTime('0000', creds.codeHash)).toBe(false)

    const url = buildWhatsAppConfirmationUrl('+221 76 021 00 00', 'NMP-2026-000001', '123456')
    expect(url).toContain('https://wa.me/221760210000?text=')
    expect(decodeURIComponent(url)).toContain('NMP-2026-000001')
    expect(decodeURIComponent(url)).toContain('123456')
  })

  it('rend les templates Annexe D sans fuiter de placeholders non remplis', () => {
    const tpl = DEFAULT_TEMPLATES_FR['order.received']!
    const rendered = renderMessageTemplate(tpl.body, {
      buyer_first_name: 'Awa',
      order_number: 'NMP-2026-000009',
      total: '6 000 F CFA',
      confirm_url: 'https://namplee.sn/c/NMP-2026-000009?t=abc',
      code: '482910',
      shop_whatsapp: '+221 76 021 00 00',
    })
    expect(rendered).toContain('Awa')
    expect(rendered).toContain('NMP-2026-000009')
    expect(rendered).toContain('482910')
    expect(rendered).not.toContain('{{')
  })
})

describe('PlaceOrderService — validations géographiques & téléphone destinataire (T-CHK-02)', () => {
  const variant: SellableVariant = {
    variantId: 'var-1',
    productId: 'prod-1',
    productName: 'Chantilly de karité aux 8 huiles',
    sku: 'NMP-KAR-8H-STD',
    formatLabel: 'Pot standard',
    price: Money.of(5000),
    productStatus: 'active',
    variantStatus: 'active',
  }

  const dakarZone: DeliveryZone = {
    id: 'zone-dkr',
    code: 'DKR',
    name: 'Dakar ville',
    communes: ['Plateau', 'Mermoz-Sacré-Cœur', 'Almadies'],
    fee: Money.of(1000),
    freeShippingThreshold: Money.of(10000),
    etaMinHours: 24,
    etaMaxHours: 48,
    active: true,
    position: 1,
  }

  function makeService(): PlaceOrderService {
    const uow: UnitOfWork = {
      run: async () => {
        throw new Error('Ne doit pas ouvrir de transaction en cas de validation échouée')
      },
    }
    const orders = {
      findByIdempotencyKey: async () => null,
      getContactReputation: async () => null,
      countPendingConfirmationByBuyerPhone: async () => 0,
    } as unknown as OrderRepository
    const inventory = {} as unknown as InventoryRepository
    const catalog = {
      getSellableVariants: async () => [variant],
    } as unknown as CatalogReader
    const shipping: ShippingConfigReader = {
      listActiveZones: async () => [dakarZone],
      getZone: async (id) => (id === 'zone-dkr' ? dakarZone : null),
      getZoneByCode: async (code) => (code === 'DKR' ? dakarZone : null),
    }
    const botVerifier: BotVerifier = { verify: async () => true }
    const rateLimiter: RateLimiter = {
      consume: async () => ({ allowed: true, remaining: 5, retryAfterSec: 0 }),
    }
    const clock: Clock = { now: () => NOW }
    return new PlaceOrderService(
      uow,
      orders,
      inventory,
      catalog,
      shipping,
      botVerifier,
      rateLimiter,
      clock,
      new DefaultIdGenerator(),
    )
  }

  const shopConfig = {
    orderNumberPrefix: 'NMP',
    confirmationWindowHours: 24,
    maxUnconfirmedOrdersPerPhone: 2,
    maxQtyPerLine: 20,
    maxItemsPerOrder: 10,
    vatRegistered: false,
    vatRateBps: 0,
    primaryShopWhatsappE164: '+221760210000',
    appBaseUrl: 'http://localhost:3000',
    ipHashSalt: 'test-salt-123456',
  }

  it('rejette une commande pour soi avec un numéro non-sénégalais (+33)', async () => {
    const quoteRes = CartPricingService.quote({
      requestedLines: [{ variantId: variant.variantId, quantity: 1 }],
      variantsById: new Map([[variant.variantId, variant]]),
      zone: dakarZone,
      settings: { maxQtyPerLine: 20, maxItemsPerOrder: 10, vatRegistered: false, vatRateBps: 0 },
    })
    expect(quoteRes.ok).toBe(true)
    if (!quoteRes.ok) return

    const service = makeService()
    const res = await service.placeOrder(
      {
        channel: 'web',
        locale: 'fr',
        lines: [{ variantId: variant.variantId, quantity: 1 }],
        buyerName: 'Aminata Diallo',
        buyerPhone: '+33612345678',
        isForSomeoneElse: false,
        deliveryZoneId: dakarZone.id,
        deliveryCommune: 'Plateau',
        deliveryNeighborhood: 'Plateau',
        deliveryLandmark: 'Près de la place de l’Indépendance',
        payer: 'buyer',
        paymentMethod: 'cash_on_delivery',
        paymentTiming: 'on_delivery',
        expectedTotalXof: quoteRes.value.total.amountXof,
        expectedQuoteHash: quoteRes.value.quoteHash,
        termsAccepted: true,
        termsVersion: '1.0.0',
        privacyVersion: '1.0.0',
        idempotencyKey: 'idem-non-sn-1',
        clientIp: '127.0.0.1',
      },
      shopConfig,
    )

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION_ERROR')
      expect(res.error.details?.field).toBe('recipient_phone')
    }
  })

  it('rejette une commune hors zone Dakar–Thiès (ex. Paris / Saint-Louis)', async () => {
    const service = makeService()
    const res = await service.placeOrder(
      {
        channel: 'web',
        locale: 'fr',
        lines: [{ variantId: variant.variantId, quantity: 1 }],
        buyerName: 'Aminata Diallo',
        buyerPhone: '+33612345678',
        isForSomeoneElse: true,
        recipientName: 'Fatou Ndiaye',
        recipientPhone: '+221771234567',
        deliveryZoneId: dakarZone.id,
        deliveryCommune: 'Saint-Louis',
        deliveryNeighborhood: 'Sor',
        deliveryLandmark: 'Pont Faidherbe',
        payer: 'buyer',
        paymentMethod: 'mobile_money_manual',
        paymentTiming: 'before_dispatch',
        expectedTotalXof: 6000,
        expectedQuoteHash: 'any',
        termsAccepted: true,
        termsVersion: '1.0.0',
        privacyVersion: '1.0.0',
        idempotencyKey: 'idem-out-of-zone-1',
        clientIp: '127.0.0.1',
      },
      shopConfig,
    )

    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.code).toBe('ZONE_NOT_SERVED')
  })
})
