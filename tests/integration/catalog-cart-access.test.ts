import { drizzle } from 'drizzle-orm/node-postgres'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeCommercePool } from '@/adapters/db/drizzle/client'
import { DrizzleCartRepository } from '@/adapters/db/drizzle/repositories/cart-repository'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

let pool: Pool
let payload: Payload

describe('Catalogue Payload, RBAC atelier (T-SEC-01) & Panier sans réservation (CA 1.4 / CA 1.7)', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl
    process.env.PAYLOAD_SECRET =
      process.env.PAYLOAD_SECRET ?? 'integration-test-payload-secret-32chars!!'
    pool = new Pool({ connectionString: testDbUrl })
    const { default: config } = await import('../../payload.config')
    payload = await getPayload({ config })
  })

  afterAll(async () => {
    await closeCommercePool()
    if (payload) {
      if (typeof payload.db.destroy === 'function') {
        await payload.db.destroy()
      }
      await (payload.db as unknown as { pool?: { end?: () => Promise<void> } }).pool?.end?.()
    }
    await pool.end()
  })

  it("CA 1.4 : refuse de passer un produit en 'active' tant que la checklist §9.6 est incomplète", async () => {
    const slug = `test-draft-${uuidv7().slice(-6)}`
    const created = await payload.create({
      collection: 'products',
      locale: 'fr',
      data: {
        slug,
        status: 'draft',
        name: 'Chantilly test incomplète',
        composition_complete: false,
      },
      overrideAccess: true,
    })

    await expect(
      payload.update({
        collection: 'products',
        id: created.id,
        data: { status: 'active' },
        overrideAccess: true,
      }),
    ).rejects.toThrow(/BR-CAT-02/)
  })

  it("CA 1.4 / T-SEC-01 : un admin au rôle 'atelier' ne peut pas modifier un produit ni un prix", async () => {
    const slug = `test-rbac-${uuidv7().slice(-6)}`
    const prod = await payload.create({
      collection: 'products',
      locale: 'fr',
      data: {
        slug,
        status: 'draft',
        name: 'Produit protégé',
        composition_complete: false,
      },
      overrideAccess: true,
    })

    const atelierEmail = `atelier-${uuidv7().slice(-6)}@namplee.local`
    const atelierUser = await payload.create({
      collection: 'admins',
      data: {
        email: atelierEmail,
        password: 'TestPassword1234!',
        name: 'Membre Atelier',
        role: 'atelier',
        active: true,
      },
      overrideAccess: true,
    })

    await expect(
      payload.update({
        collection: 'products',
        id: prod.id,
        data: { name: 'Tentative modification atelier' },
        user: atelierUser,
        overrideAccess: false,
      }),
    ).rejects.toThrow()
  })

  it("CA 1.7 : ajouter un article au panier ne réserve aucun stock dans commerce.inventory_levels", async () => {
    const db = drizzle(pool, { schema })
    const invRepo = new DrizzleInventoryRepository(db)
    const cartRepo = new DrizzleCartRepository(db)

    const variantId = uuidv7()
    await invRepo.ensureLevel(variantId, `NMP-CART-${variantId.slice(-6)}`)

    const cart = await cartRepo.createAnonymousCart({
      id: uuidv7(),
      tokenHash: `hash-${uuidv7()}`,
      locale: 'fr',
      expiresAt: new Date(Date.now() + 86_400_000),
    })

    await cartRepo.upsertItem({
      cartId: cart.id,
      variantId,
      quantity: 3,
      addedVia: 'ui',
    })

    const avail = await invRepo.getAvailability([variantId])
    expect(avail.get(variantId)?.reserved).toBe(0)
  })
})
