import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { DrizzleOrderRepository } from '@/adapters/db/drizzle/repositories/order-repository'
import { DrizzlePaymentRepository } from '@/adapters/db/drizzle/repositories/payment-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import {
  computeWaveSignatureHeader,
  WavePaymentProvider,
} from '@/adapters/payments/wave'
import { MemoryRateLimiter } from '@/adapters/ratelimit/memory'
import { CartPricingService } from '@/modules/cart'
import type { CatalogReader, SellableVariant } from '@/modules/catalog'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import { InventoryService } from '@/modules/inventory'
import { PlaceOrderService, type PlaceOrderShopConfig } from '@/modules/orders'
import { OnlinePaymentService, type PaymentProvider } from '@/modules/payments'
import { DefaultIdGenerator, Money, SystemClock, uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

const dakarZone: DeliveryZone = {
  id: 'zone-dkr-p4',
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
  vatRegistered: false,
  vatRateBps: 0,
  settingsVersion: 'p4-test',
  primaryShopWhatsappE164: '+221760210000',
  appBaseUrl: 'http://localhost:3000',
  ipHashSalt: 'p4-salt-1234567890abcdef',
}

describe('Phase 4 — Intégration PostgreSQL Paiements API, Webhooks signés, Idempotence & Remboursements', () => {
  let pool: Pool
  let db: ReturnType<typeof drizzle<typeof schema>>
  let placeOrderService: PlaceOrderService
  let onlinePaymentService: OnlinePaymentService
  const waveSecret = 'wave_whsec_integration_987654'
  const variantId = uuidv7()

  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl, max: 10 })
    db = drizzle(pool, { schema })

    await db.execute(sql`
      TRUNCATE TABLE
        commerce.payment_webhook_events,
        commerce.payments,
        commerce.shipments,
        commerce.commercial_documents,
        commerce.outbox_events,
        commerce.notifications,
        commerce.order_items,
        commerce.orders,
        commerce.contact_reputation,
        commerce.document_sequences,
        commerce.production_batches,
        commerce.inventory_levels
      RESTART IDENTITY CASCADE
    `)

    const clock = new SystemClock()
    const ids = new DefaultIdGenerator()
    const uow = new DrizzleUnitOfWork(db)
    const rateLimiter = new MemoryRateLimiter(clock)

    const invRepo = new DrizzleInventoryRepository(db)
    const invService = new InventoryService(uow, invRepo)
    await invRepo.ensureLevel(variantId, 'NMP-P4-CKC')
    await invService.recordProductionBatch({
      variantId,
      quantity: 20,
      lotCode: `LOT-P4-${Date.now()}`,
      producedOn: '2026-12-14',
      createdByAdminId: 'admin-p4',
    })

    const variant: SellableVariant = {
      variantId,
      productId: uuidv7(),
      sku: 'NMP-P4-CKC',
      productName: 'Chantilly cacao & coco',
      formatLabel: 'Bocal 250 g',
      price: Money.of(6000),
      productStatus: 'active',
      variantStatus: 'active',
    }
    const catalogReader: CatalogReader = {
      getSellableVariants: async (vIds) => (vIds.includes(variantId) ? [variant] : []),
      listProducts: async () => [],
      getProductBySlug: async () => null,
    }
    const shippingReader: ShippingConfigReader = {
      listActiveZones: async () => [dakarZone],
      getZone: async (id) => (id === dakarZone.id ? dakarZone : null),
      getZoneByCode: async (code) => (code === 'DKR' ? dakarZone : null),
    }

    const orderRepo = new DrizzleOrderRepository(db)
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
    )

    let refundSeq = 0
    const mockWaveFetch = (async (url: string | URL | Request) => {
      const u = String(url)
      if (u.endsWith('/v1/checkout/sessions')) {
        return new Response(
          JSON.stringify({
            id: 'cos_wave_int_001',
            wave_launch_url: 'https://pay.wave.com/c/cos_wave_int_001',
          }),
          { status: 200 },
        )
      }
      if (u.endsWith('/refund')) {
        refundSeq += 1
        return new Response(JSON.stringify({ id: `ref_wave_00${refundSeq}` }), { status: 200 })
      }
      return new Response(JSON.stringify({ payment_status: 'succeeded' }), { status: 200 })
    }) as typeof fetch

    const providers = new Map<string, PaymentProvider>([
      ['wave', new WavePaymentProvider('wave_api_key_int', waveSecret, mockWaveFetch)],
    ])
    const paymentRepo = new DrizzlePaymentRepository(db)
    onlinePaymentService = new OnlinePaymentService(providers, paymentRepo, uow, clock, ids)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('initie Wave, valide webhook signé -> paid, déduplique rejeu, rejette signature falsifiée et gère remboursement partiel/total', async () => {
    const quoteRes = CartPricingService.quote({
      requestedLines: [{ variantId, quantity: 1 }],
      variantsById: new Map([
        [
          variantId,
          {
            variantId,
            productId: uuidv7(),
            sku: 'NMP-P4-CKC',
            productName: 'Chantilly cacao & coco',
            formatLabel: 'Bocal 250 g',
            price: Money.of(6000),
            productStatus: 'active',
            variantStatus: 'active',
          },
        ],
      ]),
      zone: dakarZone,
      settings: {
        maxQtyPerLine: 10,
        maxItemsPerOrder: 20,
        vatRegistered: false,
        vatRateBps: 0,
        settingsVersion: shopConfig.settingsVersion,
      },
    })
    expect(quoteRes.ok).toBe(true)
    if (!quoteRes.ok) return

    const placed = await placeOrderService.placeOrder(
      {
        channel: 'web',
        locale: 'fr',
        lines: [{ variantId, quantity: 1 }],
        buyerName: 'Moussa Diagne',
        buyerPhone: '+221778889900',
        isForSomeoneElse: false,
        deliveryZoneId: dakarZone.id,
        deliveryCommune: 'Plateau',
        deliveryNeighborhood: 'Plateau',
        deliveryLandmark: 'Place indépendance',
        payer: 'buyer',
        paymentMethod: 'wave',
        paymentTiming: 'before_dispatch',
        expectedTotalXof: quoteRes.value.total.amountXof,
        expectedQuoteHash: quoteRes.value.quoteHash,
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
    if (!placed.ok) return

    const orderId = placed.value.order.id
    const orderNumber = placed.value.order.orderNumber

    // 1. Initiation paiement Wave
    const initRes = await onlinePaymentService.initiatePayment({
      orderNumberOrId: orderNumber,
      provider: 'wave',
      returnUrl: 'http://localhost:3000/merci',
      cancelUrl: 'http://localhost:3000/annule',
    })
    expect(initRes.ok).toBe(true)
    if (!initRes.ok) return
    expect(initRes.value.result.kind).toBe('redirect')
    const paymentId = initRes.value.paymentId

    // 2. Webhook falsifié -> 403 FORBIDDEN et journalisé signature_valid = false
    const forged = await onlinePaymentService.processWebhook('wave', {
      headers: { 'wave-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'a'.repeat(64)}` },
      rawBody: JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed', data: { id: 'cos_wave_int_001', amount: '7000' } }),
    })
    expect(forged.ok).toBe(false)
    if (!forged.ok) expect(forged.error.code).toBe('FORBIDDEN')

    // 3. Webhook Wave signé valide -> orders.payment_status = 'paid'
    const validRaw = JSON.stringify({
      id: 'evt_wave_ok_001',
      type: 'checkout.session.completed',
      data: { id: 'cos_wave_int_001', amount: '7000', payment_status: 'succeeded' },
    })
    const sig = computeWaveSignatureHeader(validRaw, waveSecret)
    const wh1 = await onlinePaymentService.processWebhook('wave', {
      headers: { 'wave-signature': sig },
      rawBody: validRaw,
    })
    expect(wh1.ok).toBe(true)
    if (!wh1.ok) return
    expect(wh1.value.deduplicated).toBe(false)
    expect(wh1.value.derivedOrderPaymentStatus).toBe('paid')

    // 4. Rejeu du même webhook -> dédupliqué idempotent
    const wh2 = await onlinePaymentService.processWebhook('wave', {
      headers: { 'wave-signature': sig },
      rawBody: validRaw,
    })
    expect(wh2.ok).toBe(true)
    if (wh2.ok) expect(wh2.value.deduplicated).toBe(true)

    // 5. Remboursement partiel (2000 F) -> partially_refunded, puis solde (5000 F) -> refunded
    const ref1 = await onlinePaymentService.refundPayment({
      paymentId,
      amountXof: 2000,
      reason: 'Geste commercial',
      adminId: 'admin-owner',
    })
    expect(ref1.ok).toBe(true)
    if (ref1.ok) expect(ref1.value.derivedOrderPaymentStatus).toBe('partially_refunded')

    const ref2 = await onlinePaymentService.refundPayment({
      paymentId,
      amountXof: 5000,
      reason: 'Annulation complète',
      adminId: 'admin-owner',
    })
    expect(ref2.ok).toBe(true)
    if (ref2.ok) expect(ref2.value.derivedOrderPaymentStatus).toBe('refunded')

    const [orderAfter] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId))
    expect(orderAfter?.paymentStatus).toBe('refunded')
  })
})
