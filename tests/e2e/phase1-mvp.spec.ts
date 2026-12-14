import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { InventoryService } from '@/modules/inventory'
import { uuidv7 } from '@/modules/shared'

const DB_URL =
  process.env.DATABASE_URL ?? 'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee'
const OWNER_EMAIL = 'e2e-owner@namplee.local'
const OWNER_PASSWORD = 'NampleeOwner2026!'

// PNG 1x1 valide (signature binaire 89 50 4E 47) pour satisfaire la vérification magic-bytes & sharp
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const RUN_TAG = uuidv7().slice(-6)
const DRAFT_SLUG = `e2e-nouvelle-chantilly-${RUN_TAG}`
const DRAFT_SKU = `NMP-E2E-NEW-${RUN_TAG}`

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let payload: Payload
let draftProductId = ''
let draftVariantId = ''

async function ensureLocalS3Bucket(): Promise<void> {
  const endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000'
  const bucket = process.env.S3_BUCKET ?? 'namplee-media'
  const s3 = new S3Client({
    endpoint,
    region: process.env.S3_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'namplee',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'namplee_local_dev',
    },
  })
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }))
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket })).catch(() => undefined)
  }
}

async function ensureMediaId(): Promise<string> {
  const existing = await payload.find({
    collection: 'media',
    where: { alt: { equals: 'Pot de chantilly Namplee E2E' } },
    limit: 1,
    overrideAccess: true,
  })
  if (existing.docs[0]) {
    return String(existing.docs[0].id)
  }
  const buf = Buffer.from(TINY_PNG_BASE64, 'base64')
  const created = await payload.create({
    collection: 'media',
    locale: 'fr',
    data: { alt: 'Pot de chantilly Namplee E2E' },
    file: {
      data: buf,
      mimetype: 'image/png',
      name: `e2e-pot-${RUN_TAG}.png`,
      size: buf.length,
    },
    overrideAccess: true,
  })
  return String(created.id)
}

async function ensureProductWithVariant(params: {
  slug: string
  code: string
  name: string
  tagline: string
  sku: string
  priceXof: number
  merchPosition: number
  status: 'draft' | 'active'
  mediaId: string
  ingredientId: string
}): Promise<{ productId: string; variantId: string }> {
  const foundProd = await payload.find({
    collection: 'products',
    where: { slug: { equals: params.slug } },
    limit: 1,
    overrideAccess: true,
  })

  let productId: string
  if (foundProd.docs[0]) {
    productId = String(foundProd.docs[0].id)
    await payload.update({
      collection: 'products',
      id: productId,
      locale: 'fr',
      data: { gallery: [params.mediaId], composition_complete: true },
      overrideAccess: true,
    })
  } else {
    const createdProd = await payload.create({
      collection: 'products',
      locale: 'fr',
      data: {
        code: params.code,
        slug: params.slug,
        status: 'draft',
        name: params.name,
        tagline: params.tagline,
        short_description: params.tagline,
        description: `${params.tagline} Préparé à la main à Dakar.`,
        for_whom: ['corps', 'toute_la_famille'],
        needs: ['hydratation'],
        benefits: [{ text: 'Hydrate et adoucit durablement la peau.' }],
        usage: 'Appliquer une noisette sur peau propre.',
        precautions: 'Usage externe uniquement. Conserver à l’abri de la chaleur.',
        composition: [params.ingredientId],
        key_ingredients: [params.ingredientId],
        composition_complete: true,
        gallery: [params.mediaId],
        merch_position: params.merchPosition,
        made_in: 'Sénégal',
      },
      overrideAccess: true,
    })
    productId = String(createdProd.id)
  }

  const foundVar = await payload.find({
    collection: 'product_variants',
    where: { sku: { equals: params.sku } },
    limit: 1,
    overrideAccess: true,
  })
  let variantId: string
  if (foundVar.docs[0]) {
    variantId = String(foundVar.docs[0].id)
  } else {
    const createdVar = await payload.create({
      collection: 'product_variants',
      locale: 'fr',
      data: {
        product: productId,
        sku: params.sku,
        format_label: 'Pot 200 g',
        packaging: 'bocal_verre',
        net_quantity: 200,
        unit: 'g',
        price_xof: params.priceXof,
        is_default: true,
        status: 'active',
      },
      overrideAccess: true,
    })
    variantId = String(createdVar.id)
  }

  if (params.status === 'active') {
    await payload.update({
      collection: 'products',
      id: productId,
      locale: 'fr',
      data: { status: 'active' },
      overrideAccess: true,
    })
  }

  return { productId, variantId }
}

test.describe('Phase 1 MVP — Parcours E2E normatifs (E2E-01..04 & T-CNF-01)', () => {
  test.beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL
    await ensureLocalS3Bucket()

    pool = new Pool({ connectionString: DB_URL })
    db = drizzle(pool, { schema })
    await db.delete(schema.rateLimitBuckets)
    const uow = new DrizzleUnitOfWork(db)
    const invRepo = new DrizzleInventoryRepository(db)
    const invService = new InventoryService(uow, invRepo)

    const { default: config } = await import('../../payload.config')
    payload = await getPayload({ config })

    // 1. Admin owner de test
    const existingOwner = await payload.find({
      collection: 'admins',
      where: { email: { equals: OWNER_EMAIL } },
      limit: 1,
      overrideAccess: true,
    })
    if (!existingOwner.docs[0]) {
      await payload.create({
        collection: 'admins',
        data: {
          email: OWNER_EMAIL,
          password: OWNER_PASSWORD,
          name: 'Responsable E2E',
          role: 'owner',
          active: true,
        },
        overrideAccess: true,
      })
    }

    // 2. Livreur interne actif
    const existingCourier = await payload.find({
      collection: 'couriers',
      where: { phone_e164: { equals: '+221771002030' } },
      limit: 1,
      overrideAccess: true,
    })
    if (!existingCourier.docs[0]) {
      await payload.create({
        collection: 'couriers',
        data: {
          name: 'Moussa Diop',
          phone_e164: '+221771002030',
          type: 'internal',
          active: true,
        },
        overrideAccess: true,
      })
    }

    // 3. Ingrédient + média
    const ingRes = await payload.find({
      collection: 'ingredients',
      where: { inci_name: { equals: 'Butyrospermum Parkii Butter' } },
      limit: 1,
      overrideAccess: true,
    })
    const ingredientId = String(ingRes.docs[0]!.id)
    const mediaId = await ensureMediaId()

    // 4. Produit actif en stock (merch_position: 10)
    const inStock = await ensureProductWithVariant({
      slug: 'e2e-karite-cacao',
      code: 'E2E-CKC',
      name: 'Chantilly E2E Karité & Cacao',
      tagline: 'Chantilly fondante au beurre de karité pur et cacao brut.',
      sku: 'NMP-E2E-CKC',
      priceXof: 6000,
      merchPosition: 10,
      status: 'active',
      mediaId,
      ingredientId,
    })
    await invRepo.ensureLevel(inStock.variantId, 'NMP-E2E-CKC')
    const availMap = await invRepo.getAvailability([inStock.variantId])
    if ((availMap.get(inStock.variantId)?.available ?? 0) < 20) {
      await invService.recordProductionBatch({
        variantId: inStock.variantId,
        lotCode: `LOT-E2E-${RUN_TAG}`,
        quantity: 30,
        producedOn: '2026-12-08',
        createdByAdminId: 'e2e-setup',
      })
    }

    // 5. Produit actif ÉPUISÉ (merch_position: 1 -> doit quand même apparaître APRÈS le produit en stock !)
    const outOfStock = await ensureProductWithVariant({
      slug: 'e2e-karite-epuise',
      code: 'E2E-OOS',
      name: 'Chantilly E2E Épuisée',
      tagline: 'Édition momentanément épuisée pour test BR-STK-02.',
      sku: 'NMP-E2E-OOS',
      priceXof: 5000,
      merchPosition: 1,
      status: 'active',
      mediaId,
      ingredientId,
    })
    await invRepo.ensureLevel(outOfStock.variantId, 'NMP-E2E-OOS')
    const oosAvail = await invRepo.getAvailability([outOfStock.variantId])
    if ((oosAvail.get(outOfStock.variantId)?.onHand ?? 0) > 0) {
      await invService.adjustStock({
        variantId: outOfStock.variantId,
        countedOnHand: oosAvail.get(outOfStock.variantId)?.reserved ?? 0,
        reason: 'Remise à zéro E2E',
        actor: { type: 'admin', id: 'e2e-setup' },
      })
    }

    // 6. Produit draft conforme checklist §9.6 prêt à être publié & fabriqué dans E2E-04
    const draft = await ensureProductWithVariant({
      slug: DRAFT_SLUG,
      code: `E2E-NEW-${RUN_TAG}`,
      name: `Chantilly Nouvelle ${RUN_TAG}`,
      tagline: 'Nouvelle fournée prête à être activée.',
      sku: DRAFT_SKU,
      priceXof: 5500,
      merchPosition: 5,
      status: 'draft',
      mediaId,
      ingredientId,
    })
    draftProductId = draft.productId
    draftVariantId = draft.variantId
    await invRepo.ensureLevel(draftVariantId, DRAFT_SKU)
  })

  test.afterAll(async () => {
    await pool.end()
  })

  async function loginAsOwner(page: import('@playwright/test').Page) {
    const res = await page.request.post('/api/admins/login', {
      data: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
    })
    expect(res.ok()).toBe(true)
  }

  test('E2E-01 & T-CNF-01 : commande mobile pour soi -> GET lien ne confirme pas -> POST confirme -> Atelier livre, encaisse et remet la caisse', async ({
    page,
  }) => {
    const buyerPhone = `+22177${String(Math.floor(2000000 + Math.random() * 6999999))}`

    // 1. Storefront mobile : ajout au panier
    await page.goto('/boutique')
    await page.getByTestId('quick-add-e2e-karite-cacao').click()
    await expect(page.getByTestId('header-cart-count')).toHaveText('1')

    // 2. Checkout pour soi
    await page.goto('/commande')
    await page.getByTestId('checkout-buyer-name').fill('Awa Ndiaye')
    await page.getByTestId('checkout-buyer-phone').fill(buyerPhone)
    await page.getByTestId('checkout-neighborhood').fill('Sacré-Cœur 3')
    await page.getByTestId('checkout-landmark').fill('En face de la boulangerie jaune')
    await page.getByTestId('checkout-terms').check()
    await page.getByTestId('checkout-submit').click()

    // 3. Page Merci
    await expect(page).toHaveURL(/\/commande\/merci\/NMP-/)
    const orderNumber = (await page.getByTestId('merci-order-number').textContent())!.trim()
    const confirmHref = await page.getByTestId('merci-direct-confirm-link').getAttribute('href')
    expect(confirmHref).toContain(`/c/${orderNumber}?t=`)

    // 4. T-CNF-01 : GET sur /c/[orderNumber]?t=... NE DOIT PAS confirmer la commande
    await page.goto(confirmHref!)
    await expect(page.getByTestId('confirm-order-submit')).toBeVisible()
    const [orderBeforePost] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.orderNumber, orderNumber))
    expect(orderBeforePost?.status).toBe('pending_confirmation')

    // 5. POST par clic sur "Waaw, je confirme ma commande"
    await page.getByTestId('confirm-order-submit').click()
    await expect(page.getByTestId('confirm-success')).toBeVisible()

    const [orderAfterPost] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.orderNumber, orderNumber))
    expect(orderAfterPost?.status).toBe('confirmed')

    // 6. Back-office Atelier : préparation -> prête -> livreur interne -> départ -> livré + encaissé
    await loginAsOwner(page)
    await page.goto(`/admin/atelier/commandes/${orderAfterPost!.id}`)
    await expect(page.getByTestId('atelier-order-status')).toHaveText('confirmed')

    await page.getByTestId('atelier-btn-preparing').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('preparing')

    await page.getByTestId('atelier-btn-ready').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('ready_for_dispatch')

    await page.getByTestId('atelier-assign-shipment-btn').click()
    await expect(page.getByTestId('atelier-btn-dispatch')).toBeEnabled()

    await page.getByTestId('atelier-btn-dispatch').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('out_for_delivery')

    await page.getByTestId('atelier-btn-delivered').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('delivered')
    await expect(page.getByRole('status')).toContainText('REC-')

    // 7. Remise caisse livreurs
    await page.goto('/admin/atelier/caisse')
    const remitButtons = page.locator('[data-testid^="atelier-remit-"]')
    await expect(remitButtons.first()).toBeVisible()
    const countBefore = await remitButtons.count()
    expect(countBefore).toBeGreaterThan(0)
    await remitButtons.first().click()
    await expect(remitButtons).toHaveCount(countBefore - 1)
  })

  test('E2E-02 : commande diaspora pour un proche (surprise, sans prix sur bon, prépayée Wave + Yango)', async ({
    page,
  }) => {
    const diasporaPhone = `+336${String(Math.floor(10000000 + Math.random() * 89999999))}`
    const recipientPhone = `+22178${String(Math.floor(2000000 + Math.random() * 6999999))}`

    // 2 pots = 12 000 F CFA -> livraison offerte à Dakar (>= 10 000 F CFA)
    await page.goto('/produits/e2e-karite-cacao')
    await page.getByRole('button', { name: 'Augmenter la quantité' }).click()
    await page.getByTestId('product-add-to-cart').click()
    await expect(page.getByTestId('header-cart-count')).toHaveText('2')

    await page.goto('/commande?cadeau=1')
    await page.getByTestId('checkout-buyer-name').fill('Aminata Fall')
    await page.getByTestId('checkout-buyer-phone').fill(diasporaPhone)
    await page.getByTestId('checkout-buyer-email').fill(`aminata-${RUN_TAG}@namplee.local`)
    await page.getByTestId('checkout-recipient-name').fill('Maman Khady')
    await page.getByTestId('checkout-recipient-phone').fill(recipientPhone)
    await page.getByTestId('checkout-neighborhood').fill('Almadies')
    await page.getByTestId('checkout-landmark').fill('Près du rond-point Ngor')
    await page.getByTestId('checkout-gift-message').fill('Bonne fête maman !')
    await page.getByTestId('checkout-hide-prices').check()
    await page.getByTestId('checkout-is-surprise').check()
    await page.getByTestId('checkout-pay-gift-prepay').check()
    await page.getByTestId('checkout-terms').check()
    await page.getByTestId('checkout-submit').click()

    await expect(page).toHaveURL(/\/commande\/merci\/NMP-/)
    const orderNumber = (await page.getByTestId('merci-order-number').textContent())!.trim()
    const confirmHref = await page.getByTestId('merci-direct-confirm-link').getAttribute('href')

    await page.goto(confirmHref!)
    await page.getByTestId('confirm-order-submit').click()
    await expect(page.getByTestId('confirm-success')).toBeVisible()

    const [orderRow] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.orderNumber, orderNumber))
    expect(orderRow?.shippingFeeXof).toBe(0)
    expect(orderRow?.totalXof).toBe(12000)

    await loginAsOwner(page)

    // Vérification bon de livraison sans prix (BR-CMD-03)
    await page.goto(`/admin/atelier/commandes/${orderRow!.id}/bon-livraison`)
    const slip = page.getByTestId('delivery-slip')
    await expect(slip).toHaveAttribute('data-hide-prices', 'true')
    await expect(slip).not.toContainText('F CFA')
    await expect(slip).toContainText('Bonne fête maman !')

    // Préparation -> Prête -> Yango -> blocage départ avant destinataire joint + paiement Wave
    await page.goto(`/admin/atelier/commandes/${orderRow!.id}`)
    await page.getByTestId('atelier-btn-preparing').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('preparing')
    await page.getByTestId('atelier-btn-ready').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('ready_for_dispatch')

    await page.getByTestId('atelier-ship-yango').click()
    await page.getByTestId('atelier-yango-ref').fill(`YGO-${RUN_TAG}`)
    await page.getByTestId('atelier-assign-shipment-btn').click()
    await expect(page.getByText(/Actuelle : external_provider/)).toBeVisible()

    // Bouton départ encore désactivé (ni destinataire joint ni payé)
    await expect(page.getByTestId('atelier-btn-dispatch')).toBeDisabled()

    // Confirmation destinataire
    await page.getByTestId('atelier-confirm-recipient-btn').click()
    await expect(page.getByTestId('atelier-recipient-confirmed')).toContainText('Oui')
    // Toujours désactivé tant que non payé (before_dispatch)
    await expect(page.getByTestId('atelier-btn-dispatch')).toBeDisabled()

    // Règlement Wave manuel
    await page.getByTestId('atelier-payment-ref').fill(`WAVE-${RUN_TAG}`)
    await page.getByTestId('atelier-record-payment-btn').click()
    await expect(page.getByTestId('atelier-payment-status')).toHaveText('paid')

    // Départ autorisé !
    await expect(page.getByTestId('atelier-btn-dispatch')).toBeEnabled()
    await page.getByTestId('atelier-btn-dispatch').click()
    await expect(page.getByTestId('atelier-order-status')).toHaveText('out_for_delivery')
  })

  test('E2E-03 : rupture de stock — produit épuisé déclassé en fin de catalogue + formulaire Me prévenir', async ({
    page,
  }) => {
    await page.goto('/boutique')
    const cards = page.locator('[data-testid^="product-card-"]')
    const slugsAndAvailability = await cards.evaluateAll((els) =>
      els.map((el) => ({
        testId: el.getAttribute('data-testid'),
        availability: el.getAttribute('data-availability'),
      })),
    )

    const inStockIdx = slugsAndAvailability.findIndex(
      (c) => c.testId === 'product-card-e2e-karite-cacao',
    )
    const oosIdx = slugsAndAvailability.findIndex(
      (c) => c.testId === 'product-card-e2e-karite-epuise',
    )
    expect(inStockIdx).toBeGreaterThanOrEqual(0)
    expect(oosIdx).toBeGreaterThan(inStockIdx)

    await page.goto('/produits/e2e-karite-epuise')
    await page.getByTestId('back-in-stock-contact').fill(`alerte-${RUN_TAG}@namplee.local`)
    await page.getByTestId('back-in-stock-consent').check()
    await page.getByTestId('back-in-stock-submit').click()
    await expect(page.getByTestId('back-in-stock-success')).toBeVisible()
  })

  test('E2E-04 : admin publie un produit conforme + saisit une Nouvelle fabrication => visible et achetable en boutique', async ({
    page,
  }) => {
    await loginAsOwner(page)

    // 1. Activation du produit (checklist §9.6 complète) via API Payload authentifiée
    const pubRes = await page.request.patch(`/api/products/${draftProductId}`, {
      data: { status: 'active' },
    })
    expect(pubRes.ok()).toBe(true)

    // 2. Nouvelle fabrication dans /admin/atelier/stock
    await page.goto('/admin/atelier/stock')
    await page.getByTestId('stock-variant-select').selectOption(draftVariantId)
    await page.getByTestId('stock-qty-input').fill('12')
    await page.getByTestId('stock-lot-input').fill(`LOT-NEW-${RUN_TAG}`)
    await page.getByTestId('stock-submit-btn').click()
    await expect(page.getByTestId('stock-success')).toBeVisible()

    // 3. Vérification en boutique : visible, in_stock et bouton Ajouter au panier actif
    await page.goto('/boutique')
    const newCard = page.getByTestId(`product-card-${DRAFT_SLUG}`)
    await expect(newCard).toBeVisible()
    await expect(newCard).toHaveAttribute('data-availability', 'in_stock')
    await expect(page.getByTestId(`quick-add-${DRAFT_SLUG}`)).toBeEnabled()
  })
})
