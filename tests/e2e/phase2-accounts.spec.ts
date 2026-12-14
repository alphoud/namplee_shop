import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-postgres'
import type { Payload } from 'payload'
import type { Pool } from 'pg'
import * as schema from '@/adapters/db/drizzle/schema'
import { setupInStockE2eProduct, teardownE2eResources } from './_helpers/e2e-fixtures'

const RUN_DIGITS = String(Math.floor(2000000 + Math.random() * 6999999))
const GUEST_PHONE = `+22177${RUN_DIGITS}`
const CUSTOMER_PASSWORD = 'Namplee-Phase2-2026!Ok'

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let payload: Payload
let activeProductSlug = 'e2e-karite-cacao'

test.beforeAll(async () => {
  const ctx = await setupInStockE2eProduct()
  pool = ctx.pool
  db = ctx.db
  payload = ctx.payload
  activeProductSlug = ctx.productSlug
})

test.afterAll(async () => {
  await db.delete(schema.authUsers).where(eq(schema.authUsers.phoneNumber, GUEST_PHONE))
  await teardownE2eResources(payload, pool)
})

test('E2E-05 : Commande invitée → inscription post-achat → Mes commandes → Mes proches (Tata Awa) → Recommander → sélection 1-tap', async ({
  page,
}) => {
  // 1. Parcours invité : ajout au panier depuis la fiche produit
  await page.goto(`/produits/${activeProductSlug}`)
  await page.getByTestId('product-add-to-cart').click()
  await expect(page.getByTestId('header-cart-count')).toHaveText('1')

  // 2. Finalisation de la commande en invité
  await page.goto('/commande')
  await page.getByTestId('checkout-buyer-name').fill('Awa Sène')
  await page.getByTestId('checkout-buyer-phone').fill(GUEST_PHONE)
  await page.getByTestId('checkout-buyer-email').fill(`awa.${RUN_DIGITS}@example.com`)
  await page.getByTestId('checkout-neighborhood').fill('Mermoz')
  await page.getByTestId('checkout-landmark').fill('Face boulangerie jaune')
  await page.getByTestId('checkout-terms').check()

  const submitBtn = page.getByTestId('checkout-submit')
  await expect(submitBtn).toBeEnabled()
  await submitBtn.click()

  // 3. Page Merci : création de compte post-achat avec rattachement de la commande
  await page.waitForURL(/\/commande\/merci\/NMP-/)
  const orderNumber = (await page.getByTestId('merci-order-number').innerText()).trim()
  await expect(page.getByTestId('post-signup-card')).toBeVisible()

  await page.getByTestId('post-signup-password').fill(CUSTOMER_PASSWORD)
  await page.getByTestId('post-signup-submit').click()
  await expect(page.getByTestId('post-signup-success')).toBeVisible()

  // 4. Accès à /compte/commandes : la commande invitée est bien rattachée
  await page.getByTestId('post-signup-go-orders').click()
  await page.waitForURL(/\/compte\/commandes/)
  await expect(page.getByTestId(`account-order-row-${orderNumber}`)).toBeVisible()

  // 5. Ajout d'un proche « Tata Awa » dans /compte/proches
  await page.goto('/compte/proches')
  await page.getByTestId('recipient-label').fill('Tata Awa')
  await page.getByTestId('recipient-name').fill('Awa Ndiaye')
  await page.getByTestId('recipient-phone').fill('+221 77 123 45 67')
  await page.getByTestId('recipient-commune').selectOption('Plateau')
  await page.getByTestId('recipient-neighborhood').fill('Plateau Centre')
  await page.getByTestId('recipient-landmark').fill('À côté de la banque')
  await page.getByTestId('recipient-submit').click()

  await expect(page.getByText('Tata Awa')).toBeVisible()
  await expect(page.getByText('+221771234567')).toBeVisible()

  // 6. Retour sur /compte/commandes → clic sur « Recommander » en 1 tap
  await page.goto('/compte/commandes')
  await page.getByTestId(`reorder-btn-${orderNumber}`).click()
  await page.waitForURL(/\/commande/)

  // 7. Sur /commande : panier rempli + bandeau « Mes proches enregistrés » + sélection 1-tap de Tata Awa
  await expect(page.getByTestId('header-cart-count')).toHaveText('1')
  const savedPicker = page.getByTestId('checkout-saved-recipients')
  await expect(savedPicker).toBeVisible()
  await savedPicker.getByRole('button', { name: /Tata Awa/ }).click()

  await expect(page.getByTestId('checkout-recipient-name')).toHaveValue('Awa Ndiaye')
  await expect(page.getByTestId('checkout-recipient-phone')).toHaveValue('+221771234567')
  await expect(page.getByTestId('checkout-neighborhood')).toHaveValue('Plateau Centre')
  await expect(page.getByTestId('checkout-landmark')).toHaveValue('À côté de la banque')
})
