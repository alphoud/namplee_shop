import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { DrizzleOrderRepository } from '@/adapters/db/drizzle/repositories/order-repository'
import { DrizzlePromotionRepository } from '@/adapters/db/drizzle/repositories/promotion-repository'
import { DrizzleReviewRepository } from '@/adapters/db/drizzle/repositories/review-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { MemoryRateLimiter } from '@/adapters/ratelimit/memory'
import { CartPricingService } from '@/modules/cart'
import type { CatalogReader, SellableVariant } from '@/modules/catalog'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import { InventoryService } from '@/modules/inventory'
import { CommercialDocumentService, type SellerLegalSnapshot } from '@/modules/legal'
import {
  OrderConfirmationService,
  OrderOperationsService,
  PlaceOrderService,
  type PlaceOrderShopConfig,
} from '@/modules/orders'
import { PromotionService } from '@/modules/promotions'
import { ReviewService } from '@/modules/reviews'
import { DefaultIdGenerator, Money, SystemClock, uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

const dakarZone: DeliveryZone = {
  id: 'zone-dkr-p5',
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

const shopConfig: PlaceOrderShopConfig = {
  orderNumberPrefix: 'NMP',
  confirmationWindowHours: 24,
  maxUnconfirmedOrdersPerPhone: 5,
  maxQtyPerLine: 10,
  maxItemsPerOrder: 20,
  vatRegistered: true,
  vatRateBps: 1800,
  settingsVersion: 'p5-test',
  primaryShopWhatsappE164: '+221760210000',
  appBaseUrl: 'http://localhost:3000',
  ipHashSalt: 'p5-salt-1234567890abcdef',
}

describe('Phase 5 — Intégration PostgreSQL (Facturation NINEA/Avoir, Promotions concurrentes & Avis vérifiés)', () => {
  let pool: Pool
  let db: ReturnType<typeof drizzle<typeof schema>>
  let placeOrderService: PlaceOrderService
  let confirmService: OrderConfirmationService
  let opsService: OrderOperationsService
  let promoService: PromotionService
  let reviewService: ReviewService
  let orderRepo: DrizzleOrderRepository
  let promoRepo: DrizzlePromotionRepository

  const productId = uuidv7()
  const variantId = uuidv7()

  const variant: SellableVariant = {
    variantId,
    productId,
    sku: 'NMP-P5-CKC',
    productName: 'Chantilly karité, cacao & coco',
    formatLabel: 'Bocal 250 g',
    price: Money.of(6000),
    productStatus: 'active',
    variantStatus: 'active',
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl, max: 10 })
    db = drizzle(pool, { schema })

    await db.execute(sql`
      TRUNCATE TABLE
        commerce.product_reviews,
        commerce.promotion_redemptions,
        commerce.promotions,
        commerce.commercial_documents,
        commerce.payment_webhook_events,
        commerce.payments,
        commerce.shipments,
        commerce.outbox_events,
        commerce.notifications,
        commerce.order_items,
        commerce.orders,
        commerce.contact_reputation,
        commerce.document_sequences,
        commerce.stock_movements,
        commerce.production_batches,
        commerce.inventory_levels
      RESTART IDENTITY CASCADE
    `)

    const clock = new SystemClock()
    const ids = new DefaultIdGenerator()
    const uow = new DrizzleUnitOfWork(db)
    const invRepo = new DrizzleInventoryRepository(db)
    const invService = new InventoryService(uow, invRepo)
    await invRepo.ensureLevel(variantId, variant.sku)
    await invService.recordProductionBatch({
      variantId,
      quantity: 30,
      lotCode: `LOT-P5-${uuidv7().slice(-6)}`,
      producedOn: '2026-12-14',
      createdByAdminId: 'admin-p5',
    })

    const catalogReader: CatalogReader = {
      listProducts: async () => [],
      getProductBySlug: async () => null,
      getSellableVariants: async (vIds) => (vIds.includes(variantId) ? [variant] : []),
    }
    const shippingReader: ShippingConfigReader = {
      listActiveZones: async () => [dakarZone],
      getZone: async (id) => (id === dakarZone.id ? dakarZone : null),
      getZoneByCode: async (code) => (code === 'DKR' ? dakarZone : null),
    }

    orderRepo = new DrizzleOrderRepository(db)
    promoRepo = new DrizzlePromotionRepository(db)
    promoService = new PromotionService(promoRepo, clock, ids)
    const docService = new CommercialDocumentService(
      orderRepo,
      () => ids.uuidv7(),
      () => clock.now(),
    )
    const rateLimiter = new MemoryRateLimiter(clock)

    placeOrderService = new PlaceOrderService(
      uow,
      orderRepo,
      invRepo,
      catalogReader,
      shippingReader,
      { verify: async () => true },
      rateLimiter,
      clock,
      ids,
      promoRepo,
    )
    confirmService = new OrderConfirmationService(uow, orderRepo, invRepo, clock)
    opsService = new OrderOperationsService(uow, orderRepo, invRepo, docService, clock, promoRepo)
    reviewService = new ReviewService(
      new DrizzleReviewRepository(db),
      orderRepo,
      catalogReader,
      clock,
      ids,
    )
  })

  afterAll(async () => {
    await pool.end()
  })

  it('bascule de REC-... (non immatriculé) vers FAC-... + avoir AVO-... après NINEA tout en conservant le reçu antérieur intact', async () => {
    const quote = CartPricingService.quote({
      requestedLines: [{ variantId, quantity: 1 }],
      variantsById: new Map([[variantId, variant]]),
      zone: dakarZone,
      settings: {
        maxQtyPerLine: 10,
        maxItemsPerOrder: 20,
        vatRegistered: shopConfig.vatRegistered,
        vatRateBps: shopConfig.vatRateBps,
        settingsVersion: shopConfig.settingsVersion,
      },
    })
    expect(quote.ok).toBe(true)
    if (!quote.ok) return
    const q = quote.value

    async function placeAndDeliver(phone: string, seller: SellerLegalSnapshot) {
      const placed = await placeOrderService.placeOrder(
        {
          channel: 'web',
          locale: 'fr',
          lines: [{ variantId, quantity: 1 }],
          buyerName: 'Aminata Diallo',
          buyerPhone: phone,
          isForSomeoneElse: false,
          deliveryZoneId: dakarZone.id,
          deliveryCommune: 'Plateau',
          deliveryNeighborhood: 'Plateau',
          deliveryLandmark: 'Immeuble Kébé',
          payer: 'buyer',
          paymentMethod: 'cash_on_delivery',
          paymentTiming: 'on_delivery',
          expectedTotalXof: q.total.amountXof,
          expectedQuoteHash: q.quoteHash,
          termsAccepted: true,
          termsVersion: '1.0.0',
          privacyVersion: '1.0.0',
          idempotencyKey: uuidv7(),
          turnstileToken: 'ok',
          clientIp: '127.0.0.1',
        },
        shopConfig,
      )
      expect(placed.ok).toBe(true)
      if (!placed.ok) throw new Error('placeOrder failed')

      const c1 = await confirmService.confirmByAdmin({
        orderId: placed.value.order.id,
        expectedVersion: placed.value.order.version,
        target: 'buyer',
        buyerMethod: 'phone_call',
        adminId: 'admin-owner',
      })
      expect(c1.ok).toBe(true)
      if (!c1.ok) throw new Error('confirm failed')

      const p1 = await opsService.advancePreparation({
        orderId: c1.value.id,
        expectedVersion: c1.value.version,
        toStatus: 'preparing',
        adminId: 'admin-owner',
      })
      expect(p1.ok).toBe(true)
      if (!p1.ok) throw new Error('prep failed')

      const r1 = await opsService.advancePreparation({
        orderId: p1.value.id,
        expectedVersion: p1.value.version,
        toStatus: 'ready_for_dispatch',
        adminId: 'admin-owner',
      })
      expect(r1.ok).toBe(true)
      if (!r1.ok) throw new Error('ready failed')

      const sh = await opsService.assignShipment({
        orderId: r1.value.id,
        method: 'internal_courier',
        courierId: 'cour-1',
        courierName: 'Modou',
        courierPhoneE164: '+221770001122',
        adminId: 'admin-owner',
      })
      expect(sh.ok).toBe(true)

      const d1 = await opsService.dispatchOrder({
        orderId: r1.value.id,
        expectedVersion: r1.value.version,
        adminId: 'admin-owner',
      })
      expect(d1.ok).toBe(true)
      if (!d1.ok) throw new Error('dispatch failed')

      const delivered = await opsService.completeDelivery({
        orderId: d1.value.id,
        expectedVersion: d1.value.version,
        adminId: 'admin-owner',
        sellerProfile: seller,
        codPayment: {
          method: 'cash',
          amountXof: d1.value.totalXof,
          idempotencyKey: uuidv7(),
        },
      })
      expect(delivered.ok).toBe(true)
      if (!delivered.ok) throw new Error('deliver failed')
      return delivered.value
    }

    const unregisteredSeller: SellerLegalSnapshot = {
      legalStatus: 'individual_unregistered',
      tradeName: "Namp'lee",
      responsiblePersonName: 'Fondatrice',
      city: 'Dakar',
      country: 'SN',
      phones: ['+221760210000'],
      vatRegistered: false,
      vatRateBps: 0,
    }

    const formalSeller: SellerLegalSnapshot = {
      legalStatus: 'sarl',
      tradeName: "Namp'lee",
      legalName: "Namp'lee Cosmétiques SARL",
      responsiblePersonName: 'Fondatrice',
      city: 'Dakar',
      country: 'SN',
      phones: ['+221760210000'],
      rccm: 'SN-DKR-2026-B-99999',
      ninea: '001234567-2G3',
      vatRegistered: true,
      vatRateBps: 1800,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
    }

    // 1. Avant immatriculation -> REC-...
    const out1 = await placeAndDeliver('+221771110001', unregisteredSeller)
    expect(out1.receipt.type).toBe('order_receipt')
    expect(out1.receipt.number).toMatch(/^REC-\d{4}-00001$/)

    // Avoir refusé tant que non immatriculé
    const cnRefused = await opsService.issueOrderCreditNote({
      orderId: out1.order.id,
      refundAmountXof: 2000,
      reason: 'Retour partiel',
      sellerProfile: unregisteredSeller,
      adminId: 'admin-owner',
    })
    expect(cnRefused.ok).toBe(false)

    // 2. Après immatriculation -> FAC-... automatique à la livraison + avoir AVO-...
    const out2 = await placeAndDeliver('+221771110002', formalSeller)
    expect(out2.receipt.type).toBe('invoice')
    expect(out2.receipt.number).toMatch(/^FAC-\d{4}-00001$/)
    expect(out2.receipt.sellerSnapshot.ninea).toBe('001234567-2G3')

    const cnOk = await opsService.issueOrderCreditNote({
      orderId: out2.order.id,
      refundAmountXof: 3000,
      reason: 'Geste commercial après livraison',
      sellerProfile: formalSeller,
      adminId: 'admin-owner',
    })
    expect(cnOk.ok).toBe(true)
    if (cnOk.ok) {
      expect(cnOk.value.type).toBe('credit_note')
      expect(cnOk.value.number).toMatch(/^AVO-\d{4}-00001$/)
      expect(cnOk.value.totalsSnapshot.original_invoice_number).toBe(out2.receipt.number)
    }

    // Le reçu antérieur est toujours intact et immuable
    const docs1 = await orderRepo.listCommercialDocuments(out1.order.id)
    expect(docs1[0]?.type).toBe('order_receipt')
    expect(docs1[0]?.sellerSnapshot.legal_status).toBe('individual_unregistered')

    // 3. Avis client vérifié sur la commande livrée out2 :
    // - refus allégation médicale
    const medReview = await reviewService.submitVerifiedReview({
      orderId: out2.order.id,
      orderNumber: out2.order.orderNumber,
      buyerPhone: '+221771110002',
      productId,
      rating: 5,
      comment: "Incroyable cette chantilly guérit l'eczéma en une semaine !",
    })
    expect(medReview.ok).toBe(false)

    // - avis cosmétique valide -> pending -> modération published -> agrégat PDP
    const okReview = await reviewService.submitVerifiedReview({
      orderId: out2.order.id,
      orderNumber: out2.order.orderNumber,
      buyerPhone: '+221771110002',
      productId,
      rating: 5,
      title: 'Texture aérienne',
      comment: 'Très agréable après la douche, la peau reste souple et bien hydratée toute la journée.',
    })
    expect(okReview.ok).toBe(true)
    if (!okReview.ok) return
    expect(okReview.value.status).toBe('pending')
    expect(okReview.value.authorDisplayName).toBe('Aminata D.')

    const beforePub = await reviewService.getPublishedReviewsSummary(productId)
    expect(beforePub.publishedCount).toBe(0)

    const published = await reviewService.moderateReview({
      reviewId: okReview.value.id,
      status: 'published',
      adminId: 'admin-owner',
    })
    expect(published.ok).toBe(true)

    const afterPub = await reviewService.getPublishedReviewsSummary(productId)
    expect(afterPub.publishedCount).toBe(1)
    expect(afterPub.averageRating).toBe(5)
  })

  it('applique un code promo sous concurrence (usage_limit=1 => 1 seul gagnant) et le libère à l’annulation', async () => {
    const created = await promoService.createPromotion({
      code: 'UNIQUE1000',
      label: 'Remise unique 1000 F',
      discountType: 'fixed_xof',
      discountValue: 1000,
      minSubtotalXof: 5000,
      usageLimit: 1,
      perCustomerLimit: 1,
      adminId: 'admin-owner',
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const quoteRes = CartPricingService.quote({
      requestedLines: [{ variantId, quantity: 1 }],
      variantsById: new Map([[variantId, variant]]),
      zone: dakarZone,
      settings: {
        maxQtyPerLine: 10,
        maxItemsPerOrder: 20,
        vatRegistered: shopConfig.vatRegistered,
        vatRateBps: shopConfig.vatRateBps,
        settingsVersion: shopConfig.settingsVersion,
      },
      promotion: {
        code: created.value.code,
        discountType: created.value.discountType,
        discountValue: created.value.discountValue,
        minSubtotalXof: created.value.minSubtotalXof,
        maxDiscountXof: created.value.maxDiscountXof,
      },
    })
    expect(quoteRes.ok).toBe(true)
    if (!quoteRes.ok) return
    expect(quoteRes.value.discount.amountXof).toBe(1000)
    expect(quoteRes.value.total.amountXof).toBe(6000) // 6000 - 1000 + 1000 livraison

    // 2 acheteurs concurrents sur le même code promo à usage_limit=1
    const [res1, res2] = await Promise.all([
      placeOrderService.placeOrder(
        {
          channel: 'web',
          locale: 'fr',
          lines: [{ variantId, quantity: 1 }],
          buyerName: 'Acheteur Un',
          buyerPhone: '+221772220001',
          isForSomeoneElse: false,
          deliveryZoneId: dakarZone.id,
          deliveryCommune: 'Plateau',
          deliveryNeighborhood: 'Plateau',
          deliveryLandmark: 'Place Indépendance',
          payer: 'buyer',
          paymentMethod: 'cash_on_delivery',
          paymentTiming: 'on_delivery',
          expectedTotalXof: quoteRes.value.total.amountXof,
          expectedQuoteHash: quoteRes.value.quoteHash,
          promoCode: 'unique1000',
          termsAccepted: true,
          termsVersion: '1.0.0',
          privacyVersion: '1.0.0',
          idempotencyKey: uuidv7(),
          turnstileToken: 'ok',
          clientIp: '127.0.0.1',
        },
        shopConfig,
      ),
      placeOrderService.placeOrder(
        {
          channel: 'web',
          locale: 'fr',
          lines: [{ variantId, quantity: 1 }],
          buyerName: 'Acheteur Deux',
          buyerPhone: '+221772220002',
          isForSomeoneElse: false,
          deliveryZoneId: dakarZone.id,
          deliveryCommune: 'Plateau',
          deliveryNeighborhood: 'Plateau',
          deliveryLandmark: 'Sandaga',
          payer: 'buyer',
          paymentMethod: 'cash_on_delivery',
          paymentTiming: 'on_delivery',
          expectedTotalXof: quoteRes.value.total.amountXof,
          expectedQuoteHash: quoteRes.value.quoteHash,
          promoCode: 'UNIQUE1000',
          termsAccepted: true,
          termsVersion: '1.0.0',
          privacyVersion: '1.0.0',
          idempotencyKey: uuidv7(),
          turnstileToken: 'ok',
          clientIp: '127.0.0.2',
        },
        shopConfig,
      ),
    ])

    const winners = [res1, res2].filter((r) => r.ok)
    const losers = [res1, res2].filter((r) => !r.ok)
    expect(winners.length).toBe(1)
    expect(losers.length).toBe(1)

    const winnerOrder = winners[0]!.ok ? winners[0]!.value.order : null
    expect(winnerOrder?.discountXof).toBe(1000)

    // Avis sur commande non livrée -> refusé
    const reviewNotDelivered = await reviewService.submitVerifiedReview({
      orderId: winnerOrder!.id,
      orderNumber: winnerOrder!.orderNumber,
      buyerPhone: winnerOrder!.buyerPhoneE164,
      productId,
      rating: 5,
      comment: 'Super produit mais pas encore livré donc interdit.',
    })
    expect(reviewNotDelivered.ok).toBe(false)

    // Annulation de la commande gagnante -> libère usage_count (retour à 0)
    const cancelled = await opsService.cancelOrder({
      orderId: winnerOrder!.id,
      expectedVersion: winnerOrder!.version,
      reason: 'buyer_request',
      actorType: 'admin',
      actorId: 'admin-owner',
    })
    expect(cancelled.ok).toBe(true)

    const [promoAfterCancel] = await db
      .select()
      .from(schema.promotions)
      .where(eq(schema.promotions.id, created.value.id))
    expect(promoAfterCancel?.usageCount).toBe(0)
  })
})
