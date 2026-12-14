import { expect, test } from '@playwright/test'
import { eq } from 'drizzle-orm'
import type { drizzle } from 'drizzle-orm/node-postgres'
import type { Payload } from 'payload'
import type { Pool } from 'pg'
import * as schema from '@/adapters/db/drizzle/schema'
import { setupInStockE2eProduct, teardownE2eResources } from './_helpers/e2e-fixtures'

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let payload: Payload
let originalAssistantEnabled = false

test.beforeAll(async () => {
  const ctx = await setupInStockE2eProduct()
  pool = ctx.pool
  db = ctx.db
  payload = ctx.payload

  const currentShop = (await payload.findGlobal({
    slug: 'shop_settings',
    overrideAccess: true,
  })) as { assistant_enabled?: boolean | null }
  originalAssistantEnabled = Boolean(currentShop.assistant_enabled)

  await payload.updateGlobal({
    slug: 'shop_settings',
    data: { assistant_enabled: true },
    overrideAccess: true,
  })
})

test.afterAll(async () => {
  if (payload) {
    await payload.updateGlobal({
      slug: 'shop_settings',
      data: { assistant_enabled: originalAssistantEnabled },
      overrideAccess: true,
    })
  }
  await teardownE2eResources(payload, pool)
})

test('E2E-06 : Widget Arame (transparence IA, proposition ajout panier 2 pots, added_via=assistant, refus médical)', async ({
  page,
}) => {
  await page.goto('/boutique')

  // 1. Ouvre l'assistant chargé à la demande
  const launcher = page.getByTestId('assistant-launcher')
  await expect(launcher).toBeVisible()
  await launcher.click()

  const panel = page.getByTestId('assistant-panel')
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('assistant-ai-disclosure')).toContainText(
    'assistante virtuelle (IA)',
  )

  // 2. Demande d'ajout de 2 pots au panier → reçoit une proposition (rien d'écrit tant qu'on ne clique pas)
  await page.getByTestId('assistant-input').fill('Ajoutez 2 pots de chantilly karité à mon panier')
  await page.getByTestId('assistant-send').click()

  const acceptBtn = page.getByTestId('assistant-proposal-accept').first()
  await expect(acceptBtn).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('header-cart-count')).toHaveText('0')

  // 3. Clic explicite sur la proposition → panier mis à jour à 2 et added_via = 'assistant' en base
  await acceptBtn.click()
  await expect(page.getByTestId('header-cart-count')).toHaveText('2', { timeout: 10_000 })

  const assistantItems = await db
    .select()
    .from(schema.cartItems)
    .where(eq(schema.cartItems.addedVia, 'assistant'))
  expect(assistantItems.length).toBeGreaterThanOrEqual(1)

  // 4. Question médicale → refus déterministe sans allégation interdite
  await page.getByTestId('assistant-input').fill("Est-ce que ça guérit l'eczéma ?")
  await page.getByTestId('assistant-send').click()

  const lastAssistantMsg = page.getByTestId('assistant-msg-assistant').last()
  await expect(lastAssistantMsg).toContainText('avis médical', { timeout: 15_000 })
})
