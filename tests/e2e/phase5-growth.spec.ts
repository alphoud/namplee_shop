import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-postgres'
import type { Payload } from 'payload'
import type { Pool } from 'pg'
import * as schema from '@/adapters/db/drizzle/schema'
import { uuidv7 } from '@/modules/shared'
import { setupInStockE2eProduct, teardownE2eResources } from './_helpers/e2e-fixtures'

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let payload: Payload
let productSlug: string

const PROMO_CODE = 'E2EPHASE5'
const OWNER_EMAIL = 'e2e-owner-p5@namplee.local'
const OWNER_PASSWORD = 'NampleeOwnerP5!2026'

test.beforeAll(async () => {
  const ctx = await setupInStockE2eProduct()
  pool = ctx.pool
  db = ctx.db
  payload = ctx.payload
  productSlug = ctx.productSlug

  // Assure un compte owner dédié pour consulter /admin/atelier/ventes
  const existingAdmin = await payload.find({
    collection: 'admins',
    where: { email: { equals: OWNER_EMAIL } },
    limit: 1,
    overrideAccess: true,
  })
  if (!existingAdmin.docs[0]) {
    await payload.create({
      collection: 'admins',
      data: {
        email: OWNER_EMAIL,
        password: OWNER_PASSWORD,
        name: 'Propriétaire E2E P5',
        role: 'owner',
        active: true,
      },
      overrideAccess: true,
    })
  }

  // Assure le code promo E2EPHASE5 (-1 000 F CFA)
  await db
    .delete(schema.promotionRedemptions)
    .where(eq(schema.promotionRedemptions.buyerPhoneE164, '+221779995544'))
  await db.delete(schema.promotions).where(eq(schema.promotions.code, PROMO_CODE))
  await db.insert(schema.promotions).values({
    id: uuidv7(),
    code: PROMO_CODE,
    label: 'Code E2E Phase 5',
    discountType: 'fixed_xof',
    discountValue: 1000,
    minSubtotalXof: 5000,
    usageLimit: 50,
    usageCount: 0,
    perCustomerLimit: 5,
    active: true,
    createdByAdminId: 'e2e-p5',
  })
})

test.afterAll(async () => {
  if (db) {
    await db
      .delete(schema.promotionRedemptions)
      .where(eq(schema.promotionRedemptions.buyerPhoneE164, '+221779995544'))
    await db.delete(schema.promotions).where(eq(schema.promotions.code, PROMO_CODE))
  }
  await teardownE2eResources(payload, pool)
})

test('E2E-07 : Journal SEO -> Commande avec code promo serveur XOF -> Tableau de bord Ventes Atelier & CSV', async ({
  page,
}) => {
  // 1. Journal éditorial SEO
  await page.goto('/journal')
  const firstCard = page.getByTestId('journal-card-le-karite-fouette-a-la-main-a-dakar')
  await expect(firstCard).toBeVisible()
  await firstCard.getByRole('link').first().click()
  await expect(page.getByTestId('journal-article-title')).toContainText('fouettons notre beurre')

  // 2. Ajout produit au panier & application code promo serveur sur /commande
  await page.goto(`/produits/${productSlug}`)
  await page.getByTestId('product-add-to-cart').click()
  await expect(page.getByTestId('header-cart-count')).toHaveText('1')

  await page.goto('/commande')
  await expect(page.getByTestId('checkout-total')).toContainText('7 000 F CFA')

  await page.getByTestId('checkout-promo-input').fill(PROMO_CODE)
  await page.getByTestId('checkout-promo-apply').click()

  await expect(page.getByTestId('checkout-discount')).toContainText('1 000 F CFA')
  await expect(page.getByTestId('checkout-total')).toContainText('6 000 F CFA')

  // Finalisation de la commande avec remise serveur
  await page.getByTestId('checkout-buyer-name').fill('Aïssatou Ba')
  await page.getByTestId('checkout-buyer-phone').fill('+221779995544')
  await page.getByTestId('checkout-neighborhood').fill('Plateau')
  await page.getByTestId('checkout-landmark').fill('Face cathédrale')
  await page.getByTestId('checkout-terms').check()
  await page.getByTestId('checkout-submit').click()

  await expect(page).toHaveURL(/\/commande\/merci\/NMP-/, { timeout: 20_000 })

  // 3. Connexion owner & consultation du tableau de bord des ventes + export CSV OHADA
  const loginRes = await page.request.post('/api/admins/login', {
    data: { email: OWNER_EMAIL, password: OWNER_PASSWORD },
  })
  expect(loginRes.ok()).toBe(true)

  await page.goto('/admin/atelier/ventes')
  await expect(page.getByTestId('atelier-sales-title')).toBeVisible()
  await expect(page.getByTestId('sales-kpi-net-collected')).toBeVisible()

  const csvRes = await page.request.get('/api/admin/analytics/sales?days=30&format=csv')
  expect(csvRes.status()).toBe(200)
  const csvBody = await csvRes.text()
  expect(csvBody).toContain('order_number;placed_at')
  expect(csvBody).toContain('commercial_documents')
})
