import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BetterAuthCustomerAdapter } from '@/adapters/auth/better-auth'
import { DrizzleAccountRepository } from '@/adapters/db/drizzle/repositories/account-repository'
import { DrizzleCartRepository } from '@/adapters/db/drizzle/repositories/cart-repository'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import { DrizzleOrderRepository } from '@/adapters/db/drizzle/repositories/order-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { MemoryRateLimiter } from '@/adapters/ratelimit/memory'
import type { AppEnvConfig } from '@/config/env'
import { CustomerAccountService } from '@/modules/accounts'
import { CartPricingService, CartService } from '@/modules/cart'
import type { CatalogReader, SellableVariant } from '@/modules/catalog'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import { InventoryService } from '@/modules/inventory'
import { PlaceOrderService, type PlaceOrderShopConfig } from '@/modules/orders'
import {
  DefaultIdGenerator,
  Money,
  uuidv7,
  type BotVerifier,
  type Clock,
} from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

class FixedClock implements Clock {
  constructor(private current = new Date()) {}
  now(): Date {
    return new Date(this.current.getTime())
  }
}

const dakarZone: DeliveryZone = {
  id: 'zone-dkr-p2',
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

const shopConfig: PlaceOrderShopConfig = {
  orderNumberPrefix: 'NMP',
  confirmationWindowHours: 24,
  maxUnconfirmedOrdersPerPhone: 5,
  maxQtyPerLine: 10,
  maxItemsPerOrder: 20,
  vatRegistered: false,
  vatRateBps: 0,
  settingsVersion: 'p2-test',
  primaryShopWhatsappE164: '+221760210000',
  appBaseUrl: 'http://localhost:3000',
  ipHashSalt: 'p2-integration-salt-1234567890',
}

function buildCookieHeaders(setCookies: ReadonlyArray<string>): Headers {
  const pairs = setCookies
    .map((raw) => raw.split(';')[0]?.trim())
    .filter((p): p is string => Boolean(p))
  const headers = new Headers()
  headers.set('cookie', pairs.join('; '))
  return headers
}

describe('Phase 2 — Comptes clientes, fusion panier, Recommander, Proches & RGPD/CDP', () => {
  let pool: Pool
  let db: ReturnType<typeof drizzle<typeof schema>>
  let authAdapter: BetterAuthCustomerAdapter
  let accountService: CustomerAccountService
  let cartService: CartService
  let inventoryService: InventoryService
  let placeOrderService: PlaceOrderService

  const variantIdA = uuidv7()
  const variantIdB = uuidv7()
  let currentPriceA = 5000
  let variantBStatus: 'active' | 'archived' = 'active'

  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl, max: 10 })
    db = drizzle(pool, { schema })

    await db.execute(sql`
      TRUNCATE TABLE
        auth.session,
        auth.account,
        auth.verification,
        auth."user",
        commerce.saved_recipients,
        commerce.customer_profiles,
        commerce.cart_items,
        commerce.carts,
        commerce.commercial_documents,
        commerce.payments,
        commerce.shipments,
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

    const clock = new FixedClock(new Date())
    const ids = new DefaultIdGenerator()
    const uow = new DrizzleUnitOfWork(db)
    const rateLimiter = new MemoryRateLimiter(clock)
    const botVerifier: BotVerifier = { verify: async () => true }

    const inventoryRepo = new DrizzleInventoryRepository(db)
    inventoryService = new InventoryService(uow, inventoryRepo)

    const catalogReader: CatalogReader = {
      getSellableVariants: async (variantIds) => {
        const all: SellableVariant[] = [
          {
            variantId: variantIdA,
            productId: uuidv7(),
            productName: 'Chantilly aux 8 huiles',
            sku: 'NMP-P2-8H',
            formatLabel: 'Pot 250 g',
            price: Money.of(currentPriceA),
            productStatus: 'active',
            variantStatus: 'active',
          },
          {
            variantId: variantIdB,
            productId: uuidv7(),
            productName: 'Chantilly cacao & coco',
            sku: 'NMP-P2-CKC',
            formatLabel: 'Bocal 250 g',
            price: Money.of(6000),
            productStatus: variantBStatus,
            variantStatus: variantBStatus,
          },
        ]
        return all.filter((v) => variantIds.includes(v.variantId))
      },
      listProducts: async () => [],
      getProductBySlug: async () => null,
    }

    const shippingReader: ShippingConfigReader = {
      listActiveZones: async () => [dakarZone],
      getZone: async (zoneId) => (zoneId === dakarZone.id ? dakarZone : null),
      getZoneByCode: async (code) => (code === dakarZone.code ? dakarZone : null),
    }

    const cartRepo = new DrizzleCartRepository(db)
    cartService = new CartService(cartRepo, catalogReader, inventoryRepo, shippingReader, clock, ids)

    const orderRepo = new DrizzleOrderRepository(db)
    placeOrderService = new PlaceOrderService(
      uow,
      orderRepo,
      inventoryRepo,
      catalogReader,
      shippingReader,
      botVerifier,
      rateLimiter,
      clock,
      ids,
    )

    const testEnv = {
      APP_ENV: 'local',
      APP_BASE_URL: 'http://localhost:3000',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-minimum-32-chars-ok',
    } as AppEnvConfig

    authAdapter = new BetterAuthCustomerAdapter(db, testEnv)
    const accountRepo = new DrizzleAccountRepository(db)
    accountService = new CustomerAccountService(
      authAdapter,
      accountRepo,
      cartService,
      catalogReader,
      inventoryRepo,
      shippingReader,
      uow,
      rateLimiter,
      clock,
      ids,
    )

    await inventoryRepo.ensureLevel(variantIdA, 'NMP-P2-8H')
    await inventoryRepo.ensureLevel(variantIdB, 'NMP-P2-CKC')
    await inventoryService.recordProductionBatch({
      variantId: variantIdA,
      quantity: 30,
      lotCode: `LOT-P2-A-${Date.now()}`,
      producedOn: '2026-12-01',
      createdByAdminId: 'admin-test',
    })
    await inventoryService.recordProductionBatch({
      variantId: variantIdB,
      quantity: 20,
      lotCode: `LOT-P2-B-${Date.now()}`,
      producedOn: '2026-12-01',
      createdByAdminId: 'admin-test',
    })
  })

  afterAll(async () => {
    await pool.end()
  })

  it('inscrit une cliente par téléphone seul sans exposer email synthétique et bloque les doublons', async () => {
    const reg = await accountService.register({
      name: 'Aminata Diallo',
      phone: '+221 77 111 22 33',
      email: null,
      password: 'Karite-Dakar-2026!Safe',
    })
    expect(reg.ok).toBe(true)
    if (!reg.ok) return

    expect(reg.value.session.phoneE164).toBe('+221771234567'.replace('1234567', '1112233'))
    expect(reg.value.session.email).toBeNull()
    expect(reg.value.setCookieHeaders.length).toBeGreaterThan(0)

    // Vérifie que la session Better Auth se résout via le cookie émis
    const resolved = await accountService.getSession(buildCookieHeaders(reg.value.setCookieHeaders))
    expect(resolved?.userId).toBe(reg.value.session.userId)
    expect(resolved?.email).toBeNull()

    // Doublon refusé (409 CONFLICT)
    const dup = await accountService.register({
      name: 'Autre Personne',
      phone: '+221771112233',
      password: 'Autre-MotDePasse-2026!',
    })
    expect(dup.ok).toBe(false)
    if (!dup.ok) {
      expect(dup.error.code).toBe('CONFLICT')
    }
  })

  it('applique le rate limit 5/15min sur la connexion avec message générique anti-énumération', async () => {
    const ipKey = 'ip-rate-limit-test'
    for (let i = 0; i < 5; i += 1) {
      const attempt = await accountService.login({
        phone: '+221779998877',
        password: 'Mauvais-MotDePasse-2026!',
        clientIpKey: ipKey,
      })
      expect(attempt.ok).toBe(false)
      if (!attempt.ok) {
        expect(attempt.error.code).toBe('UNAUTHORIZED')
        expect(attempt.error.message).toBe('Identifiants incorrects.')
      }
    }

    const sixth = await accountService.login({
      phone: '+221779998877',
      password: 'Mauvais-MotDePasse-2026!',
      clientIpKey: ipKey,
    })
    expect(sixth.ok).toBe(false)
    if (!sixth.ok) {
      expect(sixth.error.code).toBe('RATE_LIMITED')
    }
  })

  it('fusionne transactionnellement le panier invité dans le panier client à la connexion', async () => {
    const reg = await accountService.register({
      name: 'Khadija Ndiaye',
      phone: '+221772223344',
      password: 'Karite-Fusion-2026!Ok',
    })
    expect(reg.ok).toBe(true)
    if (!reg.ok) return

    const settings = {
      maxQtyPerLine: 10,
      maxItemsPerOrder: 20,
      vatRegistered: false,
      vatRateBps: 0,
      settingsVersion: shopConfig.settingsVersion,
    }
    // Client met 4x A dans son panier client
    const custCart = await cartService.setItemQuantity({
      tokenHash: null,
      customerUserId: reg.value.session.userId,
      locale: 'fr',
      variantId: variantIdA,
      quantity: 4,
      addedVia: 'ui',
      settings,
    })
    expect(custCart.ok).toBe(true)

    // Invité met 8x A et 1x B dans un panier anonyme
    const guestHash = `guest-hash-${uuidv7()}`
    await cartService.setItemQuantity({
      tokenHash: guestHash,
      locale: 'fr',
      variantId: variantIdA,
      quantity: 8,
      addedVia: 'ui',
      settings,
    })
    await cartService.setItemQuantity({
      tokenHash: guestHash,
      locale: 'fr',
      variantId: variantIdB,
      quantity: 1,
      addedVia: 'ui',
      settings,
    })

    // Connexion avec le cookie invité → fusion plafonnée à 10 pour A et ajout de B
    const login = await accountService.login({
      phone: '+221772223344',
      password: 'Karite-Fusion-2026!Ok',
      guestCartTokenHash: guestHash,
      maxQtyPerLine: 10,
      clientIpKey: 'ip-merge-test',
    })
    expect(login.ok).toBe(true)

    const mergedView = await cartService.getCartView({
      tokenHash: null,
      customerUserId: reg.value.session.userId,
      settings,
    })
    expect(mergedView.ok).toBe(true)
    if (!mergedView.ok) return
    const lineA = mergedView.value.quote?.lines.find((l) => l.variantId === variantIdA)
    const lineB = mergedView.value.quote?.lines.find((l) => l.variantId === variantIdB)
    expect(lineA?.quantity).toBe(10)
    expect(lineB?.quantity).toBe(1)
  })

  it('CA Phase 2 : commande invitée → inscription post-achat liée → hausse de prix → Recommander au nouveau prix', async () => {
    const guestPhone = '+33612345678'
    const settings = {
      maxQtyPerLine: 10,
      maxItemsPerOrder: 20,
      vatRegistered: false,
      vatRateBps: 0,
      settingsVersion: shopConfig.settingsVersion,
    }

    const initialQuote = CartPricingService.quote({
      requestedLines: [
        { variantId: variantIdA, quantity: 2 },
        { variantId: variantIdB, quantity: 1 },
      ],
      variantsById: new Map([
        [
          variantIdA,
          {
            variantId: variantIdA,
            productId: uuidv7(),
            productName: 'Chantilly aux 8 huiles',
            sku: 'NMP-P2-8H',
            formatLabel: 'Pot 250 g',
            price: Money.of(5000),
            productStatus: 'active',
            variantStatus: 'active',
          },
        ],
        [
          variantIdB,
          {
            variantId: variantIdB,
            productId: uuidv7(),
            productName: 'Chantilly cacao & coco',
            sku: 'NMP-P2-CKC',
            formatLabel: 'Bocal 250 g',
            price: Money.of(6000),
            productStatus: 'active',
            variantStatus: 'active',
          },
        ],
      ]),
      zone: dakarZone,
      settings,
    })
    expect(initialQuote.ok).toBe(true)
    if (!initialQuote.ok) return

    const placed = await placeOrderService.placeOrder(
      {
        channel: 'web',
        locale: 'fr',
        lines: [
          { variantId: variantIdA, quantity: 2 },
          { variantId: variantIdB, quantity: 1 },
        ],
        buyerName: 'Mariama Sarr',
        buyerPhone: guestPhone,
        buyerEmail: 'mariama@example.com',
        isForSomeoneElse: true,
        recipientName: 'Tata Awa',
        recipientPhone: '+221773334455',
        deliveryZoneId: dakarZone.id,
        deliveryCommune: 'Plateau',
        deliveryNeighborhood: 'Plateau',
        deliveryLandmark: 'Face pharmacie centrale',
        payer: 'buyer',
        paymentMethod: 'mobile_money_manual',
        paymentTiming: 'before_dispatch',
        expectedTotalXof: initialQuote.value.total.amountXof,
        expectedQuoteHash: initialQuote.value.quoteHash,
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
    const orderNumber = placed.value.order.orderNumber
    const orderId = placed.value.order.id

    // Inscription post-achat avec rattachement de la commande invitée
    const reg = await accountService.register({
      name: 'Mariama Sarr',
      phone: guestPhone,
      email: 'mariama@example.com',
      password: 'Diaspora-Dakar-2026!',
      linkOrderNumber: orderNumber,
    })
    expect(reg.ok).toBe(true)
    if (!reg.ok) return
    expect(reg.value.linkedOrder).toBe(true)

    const history = await accountService.listOrders(reg.value.session)
    expect(history.some((o) => o.orderNumber === orderNumber)).toBe(true)

    // Changement de prix catalogue (5000 -> 5500) et archivage de la variante B
    currentPriceA = 5500
    variantBStatus = 'archived'

    const reordered = await accountService.reorderOrder(reg.value.session, {
      orderIdOrNumber: orderId,
      zoneId: dakarZone.id,
      settings,
    })
    expect(reordered.ok).toBe(true)
    if (!reordered.ok) return

    expect(reordered.value.addedCount).toBe(1)
    expect(reordered.value.skippedLines).toHaveLength(1)
    expect(reordered.value.skippedLines[0]?.reason).toBe('unavailable')

    const newQuote = reordered.value.cart.quote
    expect(newQuote).not.toBeNull()
    expect(newQuote?.lines[0]?.unitPrice.amountXof).toBe(5500)
    expect(newQuote?.subtotal.amountXof).toBe(11000) // 2 × 5500 (nouveau prix !)
    expect(newQuote?.quoteHash).not.toBe(initialQuote.value.quoteHash)

    // Rétablit l'état catalogue
    currentPriceA = 5000
    variantBStatus = 'active'
  })

  it('gère le carnet Mes proches (+221, zone active, anti-IDOR), consentements, export JSON et suppression/anonymisation OHADA', async () => {
    const regA = await accountService.register({
      name: 'Fatou Diop',
      phone: '+221774445566',
      email: 'fatou@example.com',
      password: 'Fatou-Karite-2026!Ok',
    })
    const regB = await accountService.register({
      name: 'Binta Fall',
      phone: '+221775556677',
      password: 'Binta-Karite-2026!Ok',
    })
    expect(regA.ok && regB.ok).toBe(true)
    if (!regA.ok || !regB.ok) return

    // Téléphone non +221 refusé pour un proche
    const badPhone = await accountService.upsertSavedRecipient(regA.value.session, {
      label: 'Paris',
      recipientName: 'Sœur Paris',
      recipientPhone: '+33611223344',
      zoneId: dakarZone.id,
      commune: 'Plateau',
      neighborhood: 'Plateau',
      landmark: 'Immeuble bleu',
    })
    expect(badPhone.ok).toBe(false)

    // Création proche valide
    const saved = await accountService.upsertSavedRecipient(regA.value.session, {
      label: 'Maman',
      recipientName: 'Sokhna Diop',
      recipientPhone: '+221 77 666 77 88',
      zoneId: dakarZone.id,
      commune: 'Plateau',
      neighborhood: 'Point E',
      landmark: 'Près de la mosquée',
      isDefault: true,
    })
    expect(saved.ok).toBe(true)
    if (!saved.ok) return

    // Anti-IDOR : User B ne peut ni modifier ni supprimer le proche de User A
    const idorDelete = await accountService.deleteSavedRecipient(regB.value.session, saved.value.id)
    expect(idorDelete.ok).toBe(false)
    if (!idorDelete.ok) expect(idorDelete.error.code).toBe('NOT_FOUND')

    // Mise à jour des préférences marketing + journal append-only consent_records
    const prefs = await accountService.updatePreferences(regA.value.session, {
      marketingEmailOptIn: true,
      marketingWhatsappOptIn: true,
      ipHash: 'hash-ip-p2',
    })
    expect(prefs.ok).toBe(true)

    // Crée une commande rattachée à User A pour vérifier la préservation OHADA après anonymisation
    const quoteRes = CartPricingService.quote({
      requestedLines: [{ variantId: variantIdA, quantity: 1 }],
      variantsById: new Map([
        [
          variantIdA,
          {
            variantId: variantIdA,
            productId: uuidv7(),
            productName: 'Chantilly aux 8 huiles',
            sku: 'NMP-P2-8H',
            formatLabel: 'Pot 250 g',
            price: Money.of(currentPriceA),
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

    const orderA = await placeOrderService.placeOrder(
      {
        channel: 'web',
        locale: 'fr',
        customerUserId: regA.value.session.userId,
        lines: [{ variantId: variantIdA, quantity: 1 }],
        buyerName: 'Fatou Diop',
        buyerPhone: '+221774445566',
        buyerEmail: 'fatou@example.com',
        isForSomeoneElse: false,
        deliveryZoneId: dakarZone.id,
        deliveryCommune: 'Plateau',
        deliveryNeighborhood: 'Plateau',
        deliveryLandmark: 'Portail blanc',
        payer: 'buyer',
        paymentMethod: 'cash_on_delivery',
        paymentTiming: 'on_delivery',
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
    expect(orderA.ok).toBe(true)
    if (!orderA.ok) return

    // Export JSON libre-service
    const exported = await accountService.exportPersonalData(regA.value.session)
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    expect(exported.value.savedRecipients).toHaveLength(1)
    expect(exported.value.orders).toHaveLength(1)
    expect(exported.value.consents.length).toBeGreaterThanOrEqual(2)

    // Mauvais mot de passe refuse la suppression
    const badDel = await accountService.deleteAndAnonymizeAccount(regA.value.session, {
      password: 'Mauvais-MotDePasse-2026!',
      confirmation: 'SUPPRIMER',
      requestHeaders: buildCookieHeaders(regA.value.setCookieHeaders),
    })
    expect(badDel.ok).toBe(false)
    if (!badDel.ok) expect(badDel.error.code).toBe('UNAUTHORIZED')

    // Suppression vérifiée par mot de passe valide
    const okDel = await accountService.deleteAndAnonymizeAccount(regA.value.session, {
      password: 'Fatou-Karite-2026!Ok',
      confirmation: 'SUPPRIMER',
      requestHeaders: buildCookieHeaders(regA.value.setCookieHeaders),
    })
    expect(okDel.ok).toBe(true)

    // auth.user supprimé, saved_recipients supprimé, commande anonymisée mais montant OHADA préservé !
    const [remainingUser] = await db
      .select()
      .from(schema.authUsers)
      .where(eq(schema.authUsers.id, regA.value.session.userId))
    expect(remainingUser).toBeUndefined()

    const [anonOrder] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, orderA.value.order.id))
    expect(anonOrder?.buyerName).toBe('Client anonymisé')
    expect(anonOrder?.customerUserId).toBeNull()
    expect(anonOrder?.totalXof).toBe(6000) // 5000 + 1000 frais OHADA intact !
  })
})
