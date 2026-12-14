import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { DrizzleOrderRepository } from '@/adapters/db/drizzle/repositories/order-repository'
import { DrizzleOutboxRepository } from '@/adapters/db/drizzle/repositories/outbox-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { SmtpNotificationChannel } from '@/adapters/notifications/email-smtp'
import { CartPricingService } from '@/modules/cart'
import type { CatalogReader, SellableVariant } from '@/modules/catalog'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import { InventoryService } from '@/modules/inventory'
import { CommercialDocumentService, type SellerLegalSnapshot } from '@/modules/legal'
import {
  OUTBOX_BACKOFF_SECONDS,
  OutboxProcessor,
  type NotificationChannel,
} from '@/modules/notifications'
import {
  OrderConfirmationService,
  OrderOperationsService,
  PlaceOrderService,
  type PlaceOrderInput,
  type PlaceOrderShopConfig,
} from '@/modules/orders'
import {
  DefaultIdGenerator,
  Money,
  uuidv7,
  type BotVerifier,
  type Clock,
  type RateLimiter,
} from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

const smtpUrl = process.env.SMTP_URL ?? 'smtp://127.0.0.1:1025'
const mailpitApiUrl = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025/api/v1/messages'

class MutableClock implements Clock {
  constructor(private current: Date = new Date()) {}
  now(): Date {
    return new Date(this.current.getTime())
  }
  set(d: Date): void {
    this.current = new Date(d.getTime())
  }
  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms)
  }
}

const dakarZone: DeliveryZone = {
  id: 'zone-dkr-test',
  code: 'DKR',
  name: 'Dakar ville',
  communes: ['Plateau', 'Mermoz-Sacré-Cœur', 'Almadies', 'Fann-Point E-Amitié'],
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
  maxUnconfirmedOrdersPerPhone: 2,
  maxQtyPerLine: 20,
  maxItemsPerOrder: 10,
  vatRegistered: false,
  vatRateBps: 0,
  settingsVersion: 'test-v1',
  primaryShopWhatsappE164: '+221760210000',
  appBaseUrl: 'http://localhost:3000',
  ipHashSalt: 'integration-test-salt-123456',
}

const unregisteredSeller: SellerLegalSnapshot = {
  legalStatus: 'individual_unregistered',
  tradeName: "Namp'lee",
  responsiblePersonName: 'Awa Diop',
  city: 'Dakar',
  country: 'Sénégal',
  phones: ['+221 76 021 00 00'],
  ninea: null,
  rccm: null,
  vatRegistered: false,
  vatRateBps: 0,
}

const registeredSeller: SellerLegalSnapshot = {
  ...unregisteredSeller,
  legalStatus: 'suarl',
  legalName: "NAMP'LEE COSMETIQUES SUARL",
  ninea: '009876543-2G2',
  rccm: 'SN-DKR-2026-B-12345',
}

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let uow: DrizzleUnitOfWork
let inventoryRepo: DrizzleInventoryRepository
let inventoryService: InventoryService
let orderRepo: DrizzleOrderRepository
let outboxRepo: DrizzleOutboxRepository
let ids: DefaultIdGenerator

function uniquePhoneSn(seed: number): string {
  const suffix = String((Date.now() % 1_000_000) * 10 + (seed % 10)).padStart(7, '0').slice(-7)
  return `+22177${suffix}`
}

async function createSeededVariant(priceXof = 5000, initialStock = 20): Promise<SellableVariant> {
  const variantId = uuidv7()
  const sku = `NMP-TST-${variantId.slice(-6)}`
  await inventoryRepo.ensureLevel(variantId, sku)
  if (initialStock > 0) {
    const res = await inventoryService.recordProductionBatch({
      variantId,
      lotCode: `LOT-${variantId.slice(-6)}`,
      quantity: initialStock,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-test',
    })
    expect(res.ok).toBe(true)
  }
  return {
    variantId,
    productId: uuidv7(),
    productName: 'Chantilly de karité aux 8 huiles',
    sku,
    formatLabel: 'Pot standard',
    price: Money.of(priceXof),
    productStatus: 'active',
    variantStatus: 'active',
  }
}

function makeOrderServices(
  variants: SellableVariant[],
  clock: Clock,
): {
  placeOrderService: PlaceOrderService
  confirmationService: OrderConfirmationService
  operationsService: OrderOperationsService
  docService: CommercialDocumentService
} {
  const catalog: CatalogReader = {
    listProducts: async () => [],
    getProductBySlug: async () => null,
    getSellableVariants: async (vIds) => variants.filter((v) => vIds.includes(v.variantId)),
  }
  const shipping: ShippingConfigReader = {
    listActiveZones: async () => [dakarZone],
    getZone: async (id) => (id === dakarZone.id ? dakarZone : null),
    getZoneByCode: async (code) => (code === dakarZone.code ? dakarZone : null),
  }
  const botVerifier: BotVerifier = { verify: async () => true }
  const rateLimiter: RateLimiter = {
    consume: async () => ({ allowed: true, remaining: 50, retryAfterSec: 0 }),
  }

  const docService = new CommercialDocumentService(
    orderRepo,
    () => ids.uuidv7(),
    () => clock.now(),
  )
  const placeOrderService = new PlaceOrderService(
    uow,
    orderRepo,
    inventoryRepo,
    catalog,
    shipping,
    botVerifier,
    rateLimiter,
    clock,
    ids,
  )
  const confirmationService = new OrderConfirmationService(uow, orderRepo, inventoryRepo, clock)
  const operationsService = new OrderOperationsService(
    uow,
    orderRepo,
    inventoryRepo,
    docService,
    clock,
  )

  return { placeOrderService, confirmationService, operationsService, docService }
}

function computeValidQuote(variant: SellableVariant, quantity: number) {
  const res = CartPricingService.quote({
    requestedLines: [{ variantId: variant.variantId, quantity }],
    variantsById: new Map([[variant.variantId, variant]]),
    zone: dakarZone,
    settings: {
      maxQtyPerLine: shopConfig.maxQtyPerLine,
      maxItemsPerOrder: shopConfig.maxItemsPerOrder,
      vatRegistered: shopConfig.vatRegistered,
      vatRateBps: shopConfig.vatRateBps,
      settingsVersion: shopConfig.settingsVersion,
    },
  })
  if (!res.ok) throw new Error(`Quote failed: ${res.error.code}`)
  return res.value
}

function buildBasePlaceOrderInput(
  variant: SellableVariant,
  quantity: number,
  overrides: Partial<PlaceOrderInput> = {},
): PlaceOrderInput {
  const quote = computeValidQuote(variant, quantity)
  const buyerPhone = overrides.buyerPhone ?? uniquePhoneSn(Math.floor(Math.random() * 9))
  return {
    channel: 'web',
    locale: 'fr',
    lines: [{ variantId: variant.variantId, quantity }],
    buyerName: 'Awa Diop',
    buyerPhone,
    buyerEmail: null,
    buyerWhatsapp: true,
    isForSomeoneElse: false,
    deliveryZoneId: dakarZone.id,
    deliveryCommune: 'Plateau',
    deliveryNeighborhood: 'Plateau',
    deliveryLandmark: 'Près de la place de l’Indépendance',
    payer: 'buyer',
    paymentMethod: 'cash_on_delivery',
    paymentTiming: 'on_delivery',
    expectedTotalXof: quote.total.amountXof,
    expectedQuoteHash: quote.quoteHash,
    termsAccepted: true,
    termsVersion: '1.0.0',
    privacyVersion: '1.0.0',
    idempotencyKey: uuidv7(),
    clientIp: '127.0.0.1',
    ...overrides,
  }
}

describe('Cycle de vie commandes, confirmation, documents légaux & outbox (Lot 3)', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl, max: 20 })
    db = drizzle(pool, { schema })
    uow = new DrizzleUnitOfWork(db)
    inventoryRepo = new DrizzleInventoryRepository(db)
    inventoryService = new InventoryService(uow, inventoryRepo)
    orderRepo = new DrizzleOrderRepository(db)
    outboxRepo = new DrizzleOutboxRepository(db)
    ids = new DefaultIdGenerator()
  })

  afterAll(async () => {
    await pool.end()
  })

  it('T-PRC-02 : rejette un devis périmé (expectedQuoteHash / expectedTotalXof) avec PRICE_CHANGED sans toucher au stock', async () => {
    const variant = await createSeededVariant(5000, 10)
    const clock = new MutableClock(new Date('2026-12-08T10:00:00.000Z'))
    const { placeOrderService } = makeOrderServices([variant], clock)

    const input = buildBasePlaceOrderInput(variant, 1, {
      expectedTotalXof: 4000,
      expectedQuoteHash: 'stale-hash-000',
    })
    const res = await placeOrderService.placeOrder(input, shopConfig)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.error.code).toBe('PRICE_CHANGED')
      expect(res.error.details?.newTotalXof).toBe(6000)
      expect(typeof res.error.details?.newQuoteHash).toBe('string')
    }

    const avail = await inventoryService.getAvailability([variant.variantId])
    expect(avail.get(variant.variantId)?.reserved).toBe(0)
  })

  it('T-ORD-01 & T-ORD-02 : idempotence stricte (replay identique => 1 commande ; payload modifié => IDEMPOTENCY_KEY_REUSED)', async () => {
    const variant = await createSeededVariant(5000, 10)
    const clock = new MutableClock(new Date('2026-12-08T10:05:00.000Z'))
    const { placeOrderService } = makeOrderServices([variant], clock)

    const idemKey = uuidv7()
    const input = buildBasePlaceOrderInput(variant, 2, { idempotencyKey: idemKey })

    const first = await placeOrderService.placeOrder(input, shopConfig)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.value.idempotentReplay).toBe(false)
    expect(first.value.order.status).toBe('pending_confirmation')

    // T-ORD-01 : rejeu identique
    const second = await placeOrderService.placeOrder(input, shopConfig)
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.value.idempotentReplay).toBe(true)
    expect(second.value.order.id).toBe(first.value.order.id)

    // Vérifie qu'une seule commande et une seule réservation de 2 unités existent
    const avail = await inventoryService.getAvailability([variant.variantId])
    expect(avail.get(variant.variantId)?.reserved).toBe(2)

    // T-ORD-02 : même clé d'idempotence avec payload modifié (quantité 3 au lieu de 2)
    const modifiedQuote = computeValidQuote(variant, 3)
    const third = await placeOrderService.placeOrder(
      {
        ...input,
        lines: [{ variantId: variant.variantId, quantity: 3 }],
        expectedTotalXof: modifiedQuote.total.amountXof,
        expectedQuoteHash: modifiedQuote.quoteHash,
      },
      shopConfig,
    )
    expect(third.ok).toBe(false)
    if (!third.ok) {
      expect(third.error.code).toBe('IDEMPOTENCY_KEY_REUSED')
    }
  })

  it('T-CNF-01 : GET inspectConfirmationLink ne confirme jamais ; POST confirmOrderByLink confirme une seule fois et efface le token', async () => {
    const variant = await createSeededVariant(6000, 10)
    const clock = new MutableClock(new Date('2026-12-08T10:10:00.000Z'))
    const { placeOrderService, confirmationService } = makeOrderServices([variant], clock)

    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return

    const token = placed.value.confirmationToken!
    const orderNumber = placed.value.order.orderNumber

    // GET : lecture seule
    const viewRes = await confirmationService.inspectConfirmationLink(orderNumber, token)
    expect(viewRes.ok).toBe(true)
    if (viewRes.ok) {
      expect(viewRes.value.alreadyConfirmed).toBe(false)
      expect(viewRes.value.status).toBe('pending_confirmation')
    }
    const afterGet = await orderRepo.findByOrderNumber(orderNumber)
    expect(afterGet?.status).toBe('pending_confirmation')
    expect(afterGet?.confirmationTokenHash).not.toBeNull()

    // POST : confirmation effective
    const confirmRes = await confirmationService.confirmOrderByLink(orderNumber, token)
    expect(confirmRes.ok).toBe(true)
    if (confirmRes.ok) {
      expect(confirmRes.value.status).toBe('confirmed')
      expect(confirmRes.value.buyerConfirmedAt).not.toBeNull()
      expect(confirmRes.value.confirmationTokenHash).toBeNull()
    }
  })

  it('T-ORD-03 & T-ORD-07 : cadeau diaspora before_dispatch + Yango manuel — bloque out_for_delivery avant confirmation destinataire ET paiement', async () => {
    const variant = await createSeededVariant(6000, 10)
    const clock = new MutableClock(new Date('2026-12-08T10:20:00.000Z'))
    const { placeOrderService, confirmationService, operationsService } = makeOrderServices(
      [variant],
      clock,
    )

    // Commande diaspora (+33) pour un proche à Dakar (+221), paiement avant départ
    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 2, {
        buyerName: 'Aminata Diallo',
        buyerPhone: '+33612345678',
        isForSomeoneElse: true,
        isSurprise: true,
        recipientName: 'Fatou Ndiaye',
        recipientPhone: uniquePhoneSn(3),
        hidePricesOnSlip: true,
        giftMessage: 'Avec tout mon amour depuis Paris',
        payer: 'buyer',
        paymentMethod: 'mobile_money_manual',
        paymentTiming: 'before_dispatch',
      }),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return

    // Confirmation acheteur (lien) -> recipientConfirmedAt reste NULL car isForSomeoneElse = true
    const confirmed = await confirmationService.confirmOrderByLink(
      placed.value.order.orderNumber,
      placed.value.confirmationToken!,
    )
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    expect(confirmed.value.recipientConfirmedAt).toBeNull()

    // Préparation -> ready_for_dispatch
    const prep = await operationsService.advancePreparation({
      orderId: confirmed.value.id,
      expectedVersion: confirmed.value.version,
      toStatus: 'preparing',
      adminId: 'admin-atelier',
    })
    expect(prep.ok).toBe(true)
    if (!prep.ok) return

    const ready = await operationsService.advancePreparation({
      orderId: prep.value.id,
      expectedVersion: prep.value.version,
      toStatus: 'ready_for_dispatch',
      adminId: 'admin-atelier',
    })
    expect(ready.ok).toBe(true)
    if (!ready.ok) return

    // Affectation prestataire externe Yango en mode manuel
    const ship = await operationsService.assignShipment({
      orderId: ready.value.id,
      method: 'external_provider',
      providerCode: 'yango',
      providerReference: 'YGO-DKR-8841',
      providerTrackingUrl: 'https://yango.com/track/YGO-DKR-8841',
      costXof: 1500,
      adminId: 'admin-atelier',
    })
    expect(ship.ok).toBe(true)
    if (!ship.ok) return
    expect(ship.value.providerCode).toBe('yango')
    expect(ship.value.cashToCollectXof).toBe(0)

    // 1er essai départ : échoue car destinataire pas encore joint (BR-CNF-03)
    const dispatchNoRecipient = await operationsService.dispatchOrder({
      orderId: ready.value.id,
      expectedVersion: ready.value.version,
      adminId: 'admin-atelier',
    })
    expect(dispatchNoRecipient.ok).toBe(false)
    if (!dispatchNoRecipient.ok) expect(dispatchNoRecipient.error.code).toBe('INVALID_TRANSITION')

    // Admin joint le destinataire
    const recipConfirmed = await confirmationService.confirmByAdmin({
      orderId: ready.value.id,
      expectedVersion: ready.value.version,
      target: 'recipient',
      recipientMethod: 'phone_call',
      adminId: 'admin-atelier',
    })
    expect(recipConfirmed.ok).toBe(true)
    if (!recipConfirmed.ok) return
    expect(recipConfirmed.value.recipientConfirmedAt).not.toBeNull()

    // 2e essai départ : échoue encore car before_dispatch non payée (BR-CNF-04)
    const dispatchUnpaid = await operationsService.dispatchOrder({
      orderId: recipConfirmed.value.id,
      expectedVersion: recipConfirmed.value.version,
      adminId: 'admin-atelier',
    })
    expect(dispatchUnpaid.ok).toBe(false)
    if (!dispatchUnpaid.ok) expect(dispatchUnpaid.error.code).toBe('INVALID_TRANSITION')

    // Admin enregistre le transfert Wave manuel
    const paid = await operationsService.recordManualPayment({
      orderId: recipConfirmed.value.id,
      method: 'wave_transfer',
      amountXof: recipConfirmed.value.totalXof,
      manualReference: 'WAVE-TX-99210',
      idempotencyKey: uuidv7(),
      adminId: 'admin-atelier',
    })
    expect(paid.ok).toBe(true)
    if (!paid.ok) return
    expect(paid.value.paymentStatus).toBe('paid')

    // 3e essai départ : réussit ! Stock bascule de reserved -> sorti (on_hand: 10->8, reserved: 2->0)
    const dispatched = await operationsService.dispatchOrder({
      orderId: recipConfirmed.value.id,
      expectedVersion: recipConfirmed.value.version,
      adminId: 'admin-atelier',
    })
    expect(dispatched.ok).toBe(true)
    if (!dispatched.ok) return
    expect(dispatched.value.status).toBe('out_for_delivery')

    const availAfterDispatch = await inventoryService.getAvailability([variant.variantId])
    expect(availAfterDispatch.get(variant.variantId)?.onHand).toBe(8)
    expect(availAfterDispatch.get(variant.variantId)?.reserved).toBe(0)

    // Clôture livraison -> delivered + émission automatique d'un reçu REC-YYYY-xxxxx
    const delivered = await operationsService.completeDelivery({
      orderId: dispatched.value.id,
      expectedVersion: dispatched.value.version,
      adminId: 'admin-atelier',
      sellerProfile: unregisteredSeller,
      proofNote: 'Remis en main propre à Fatou',
    })
    expect(delivered.ok).toBe(true)
    if (!delivered.ok) return
    expect(delivered.value.order.status).toBe('delivered')
    expect(delivered.value.receipt.type).toBe('order_receipt')
    expect(delivered.value.receipt.number).toMatch(/^REC-2026-\d{5}$/)
  })

  it('T-ORD-04 : course parallèle confirmation vs expiration => strictement un seul gagnant et stock cohérent', async () => {
    const variant = await createSeededVariant(5000, 10)
    const placedAt = new Date('2026-12-08T11:00:00.000Z')
    const placeClock = new MutableClock(placedAt)
    const { placeOrderService } = makeOrderServices([variant], placeClock)

    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 3),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return

    const expiry = placed.value.order.confirmationExpiresAt
    // Horloge de confirmation à expiry - 5 ms ; horloge d'expiration à expiry + 5 ms
    const confirmClock = new MutableClock(new Date(expiry.getTime() - 5))
    const expireClock = new MutableClock(new Date(expiry.getTime() + 5))

    const confirmSvc = new OrderConfirmationService(uow, orderRepo, inventoryRepo, confirmClock)
    const expireSvc = new OrderConfirmationService(uow, orderRepo, inventoryRepo, expireClock)

    const [confirmRes, expireRes] = await Promise.all([
      confirmSvc.confirmOrderByLink(placed.value.order.orderNumber, placed.value.confirmationToken!),
      expireSvc.expireUnconfirmedOrders(2, 50),
    ])

    const finalOrder = await orderRepo.findById(placed.value.order.id)
    expect(finalOrder).not.toBeNull()
    const avail = await inventoryService.getAvailability([variant.variantId])
    const expiredThisOrder = expireRes.expiredOrderIds.includes(placed.value.order.id)

    // Exactement un gagnant : soit confirmée (stock toujours réservé), soit expirée/annulée (stock libéré)
    expect(confirmRes.ok !== expiredThisOrder).toBe(true)
    if (confirmRes.ok) {
      expect(finalOrder?.status).toBe('confirmed')
      expect(avail.get(variant.variantId)?.reserved).toBe(3)
    } else {
      expect(confirmRes.error.code).toBe('CONFIRMATION_EXPIRED')
      expect(finalOrder?.status).toBe('cancelled')
      expect(finalOrder?.cancelReason).toBe('unconfirmed_timeout')
      expect(avail.get(variant.variantId)?.reserved).toBe(0)
    }
  })

  it('T-ORD-05 : verrouillage optimiste — annulation vs mise en préparation simultanées => 1 succès + 1 CONFLICT_STALE_ORDER', async () => {
    const variant = await createSeededVariant(5000, 10)
    const clock = new MutableClock(new Date('2026-12-08T12:00:00.000Z'))
    const { placeOrderService, confirmationService, operationsService } = makeOrderServices(
      [variant],
      clock,
    )

    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 2),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return

    const confirmed = await confirmationService.confirmOrderByLink(
      placed.value.order.orderNumber,
      placed.value.confirmationToken!,
    )
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return

    const staleVersion = confirmed.value.version
    const [cancelRes, prepRes] = await Promise.all([
      operationsService.cancelOrder({
        orderId: confirmed.value.id,
        expectedVersion: staleVersion,
        reason: 'buyer_request',
        actorType: 'admin',
        actorId: 'admin-1',
      }),
      operationsService.advancePreparation({
        orderId: confirmed.value.id,
        expectedVersion: staleVersion,
        toStatus: 'preparing',
        adminId: 'admin-2',
      }),
    ])

    expect(cancelRes.ok !== prepRes.ok).toBe(true)
    const loser = cancelRes.ok ? prepRes : cancelRes
    expect(loser.ok).toBe(false)
    if (!loser.ok) {
      expect(loser.error.code).toBe('CONFLICT_STALE_ORDER')
    }
  })

  it('T-CHK-01 : refuse une 3e commande non confirmée pour le même numéro acheteur (TOO_MANY_PENDING_ORDERS)', async () => {
    const variant = await createSeededVariant(5000, 20)
    const clock = new MutableClock(new Date('2026-12-08T13:00:00.000Z'))
    const { placeOrderService } = makeOrderServices([variant], clock)
    const sameBuyerPhone = uniquePhoneSn(7)

    const r1 = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1, { buyerPhone: sameBuyerPhone }),
      shopConfig,
    )
    const r2 = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1, { buyerPhone: sameBuyerPhone }),
      shopConfig,
    )
    const r3 = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1, { buyerPhone: sameBuyerPhone }),
      shopConfig,
    )

    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
    expect(r3.ok).toBe(false)
    if (!r3.ok) {
      expect(r3.error.code).toBe('TOO_MANY_PENDING_ORDERS')
    }
  })

  it('T-LEG-01 : bloque issueInvoice en individual_unregistered, émet REC-YYYY-xxxxx puis FAC-YYYY-xxxxx après NINEA', async () => {
    const variant = await createSeededVariant(5000, 10)
    const clock = new MutableClock(new Date('2026-12-08T14:00:00.000Z'))
    const { placeOrderService, docService } = makeOrderServices([variant], clock)

    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return
    const order = placed.value.order

    // Facture interdite sans NINEA / statut individual_unregistered
    const blockedInvoice = await uow.run((tx) =>
      docService.issueInvoice(tx, order, unregisteredSeller),
    )
    expect(blockedInvoice.ok).toBe(false)
    if (!blockedInvoice.ok) {
      expect(blockedInvoice.error.code).toBe('VALIDATION_ERROR')
    }

    // Reçu autorisé
    const receipt = await uow.run((tx) =>
      docService.issueOrderReceipt(tx, order, unregisteredSeller),
    )
    expect(receipt.ok).toBe(true)
    if (receipt.ok) {
      expect(receipt.value.number).toMatch(/^REC-2026-\d{5}$/)
    }

    // Facture autorisée après passage en SUARL + NINEA
    const invoice = await uow.run((tx) => docService.issueInvoice(tx, order, registeredSeller))
    expect(invoice.ok).toBe(true)
    if (invoice.ok) {
      expect(invoice.value.number).toMatch(/^FAC-2026-\d{5}$/)
    }

    const docs = await db
      .select()
      .from(schema.commercialDocuments)
      .where(eq(schema.commercialDocuments.orderId, order.id))
    expect(docs.map((d) => d.type).sort()).toEqual(['invoice', 'order_receipt'])
  })

  it('CA 1.11 : outbox envoie order.received & order.confirmed via SMTP Mailpit, et passe en dead à la 6e erreur', async () => {
    const variant = await createSeededVariant(5000, 10)
    const clock = new MutableClock(new Date(Date.now() + 5_000))
    const { placeOrderService, confirmationService } = makeOrderServices([variant], clock)

    const uniqueEmail = `cliente-${uuidv7().slice(-8)}@namplee.local`
    const placed = await placeOrderService.placeOrder(
      buildBasePlaceOrderInput(variant, 1, { buyerEmail: uniqueEmail }),
      shopConfig,
    )
    expect(placed.ok).toBe(true)
    if (!placed.ok) return

    const confirmed = await confirmationService.confirmOrderByLink(
      placed.value.order.orderNumber,
      placed.value.confirmationToken!,
    )
    expect(confirmed.ok).toBe(true)

    // Draine l'outbox vers Mailpit réel (127.0.0.1:1025)
    const smtpChannel = new SmtpNotificationChannel(smtpUrl, "Namp'lee <bonjour@namplee.sn>")
    const processor = new OutboxProcessor(outboxRepo, smtpChannel, clock, {
      shopWhatsappDisplay: '+221 76 021 00 00',
      appBaseUrl: 'http://localhost:3000',
    })

    // Traite plusieurs lots au cas où des événements précédents d'autres tests sont en file
    for (let i = 0; i < 10; i += 1) {
      const summary = await processor.processBatch(50)
      if (summary.claimed === 0) break
    }

    const notifRows = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.recipient, uniqueEmail))
    const keys = notifRows.filter((n) => n.status === 'sent').map((n) => n.templateKey).sort()
    expect(keys).toEqual(['order.confirmed', 'order.received'])

    const orderOutbox = await db
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.aggregateId, placed.value.order.id))
    expect(orderOutbox.length).toBeGreaterThanOrEqual(2)
    expect(orderOutbox.every((e) => e.status === 'done')).toBe(true)

    // Vérification sur l'API HTTP Mailpit si joignable
    try {
      const resp = await fetch(`${mailpitApiUrl}?limit=50`)
      if (resp.ok) {
        const body = (await resp.json()) as {
          messages?: Array<{ To?: Array<{ Address?: string }> }>
        }
        const matched = (body.messages ?? []).filter((m) =>
          (m.To ?? []).some((t) => t.Address === uniqueEmail),
        )
        expect(matched.length).toBeGreaterThanOrEqual(2)
      }
    } catch {
      // Si l'API HTTP 8025 n'est pas joignable depuis l'environnement, la livraison SMTP vérifiée ci-dessus fait foi
    }

    // Test retry exponentiel -> dead à la 6e tentative
    const failingEventId = uuidv7()
    const deadLetters: string[] = []
    const retryClock = new MutableClock(new Date('2026-12-08T16:00:00.000Z'))
    await db.insert(schema.outboxEvents).values({
      id: failingEventId,
      eventType: 'order.confirmed',
      aggregateType: 'order',
      aggregateId: placed.value.order.id,
      payload: {
        orderId: placed.value.order.id,
        orderNumber: placed.value.order.orderNumber,
        buyerName: 'Awa Diop',
        buyerEmail: `fail-${failingEventId.slice(-6)}@namplee.local`,
        locale: 'fr',
      },
      status: 'pending',
      nextAttemptAt: retryClock.now(),
    })

    const failingChannel: NotificationChannel = {
      channel: 'email',
      providerName: 'failing-mock',
      send: async () => {
        throw new Error('SMTP 550 temporary failure')
      },
    }
    const failingProcessor = new OutboxProcessor(outboxRepo, failingChannel, retryClock, {
      shopWhatsappDisplay: '+221 76 021 00 00',
      appBaseUrl: 'http://localhost:3000',
      onDeadLetter: async (evt) => {
        deadLetters.push(evt.id)
      },
    })

    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const batch = await failingProcessor.processBatch(20)
      expect(batch.failed).toBeGreaterThanOrEqual(1)

      const rows = await db.execute<{
        status: string
        attempts: number
        next_attempt_at: Date | null
      }>(sql`
        SELECT status, attempts, next_attempt_at
          FROM commerce.outbox_events
         WHERE id = ${failingEventId}
      `)
      const row = rows.rows[0]!
      expect(row.attempts).toBe(attempt)
      if (attempt < 6) {
        expect(row.status).toBe('pending')
        expect(row.next_attempt_at).not.toBeNull()
        const expectedDelayMs = OUTBOX_BACKOFF_SECONDS[attempt - 1]! * 1000
        retryClock.advanceMs(expectedDelayMs + 1000)
      } else {
        expect(row.status).toBe('dead')
        expect(deadLetters).toContain(failingEventId)
      }
    }
  })
})
