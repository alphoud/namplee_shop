import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { InventoryService } from '@/modules/inventory'
import { uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let uow: DrizzleUnitOfWork
let repo: DrizzleInventoryRepository
let service: InventoryService

async function insertDummyOrder(orderId: string): Promise<void> {
  const now = new Date().toISOString()
  await pool.query(
    `INSERT INTO commerce.orders (
      id, order_number, channel, status,
      buyer_name, buyer_phone_e164, buyer_country_code,
      is_for_someone_else, recipient_name, recipient_phone_e164,
      delivery_zone_id, delivery_zone_name, delivery_commune, delivery_neighborhood, delivery_landmark,
      confirmation_expires_at,
      payer, payment_method, payment_timing, payment_status,
      subtotal_xof, discount_xof, shipping_fee_xof, tax_included_xof, total_xof, pricing_snapshot,
      terms_version, privacy_version, accepted_terms_at, idempotency_key, request_fingerprint, placed_at
    ) VALUES (
      $1, $2, 'web', 'pending_confirmation',
      'Cliente Test', '+221771111111', 'SN',
      false, 'Cliente Test', '+221771111111',
      'DKR', 'Dakar ville', 'Plateau', 'Plateau', 'Repère test',
      $3,
      'buyer', 'cash_on_delivery', 'on_delivery', 'unpaid',
      5000, 0, 1000, 0, 6000, '{}'::jsonb,
      '1.0.0', '1.0.0', $3, $4, 'fp-conc', $3
    )`,
    [orderId, `NMP-INV-${orderId.slice(-8)}`, now, uuidv7()],
  )
}

describe('Module Inventory ACID & Concurrence sur PostgreSQL 17 (T-INV-01, T-INV-02, T-INV-04)', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl, max: 25 })
    db = drizzle(pool, { schema })
    uow = new DrizzleUnitOfWork(db)
    repo = new DrizzleInventoryRepository(db)
    service = new InventoryService(uow, repo)
  })

  afterAll(async () => {
    await pool.end()
  })

  it('T-INV-01 : 50 réservations parallèles sur un stock de 10 => exactement 10 succès et 0 survente', async () => {
    const variantId = uuidv7()
    const sku = `NMP-CONC-${variantId.slice(-6)}`
    await repo.ensureLevel(variantId, sku)

    const prodRes = await service.recordProductionBatch({
      variantId,
      lotCode: `LOT-CONC-${variantId.slice(-6)}`,
      quantity: 10,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-test',
    })
    expect(prodRes.ok).toBe(true)

    const orderIds = Array.from({ length: 50 }, () => uuidv7())
    await Promise.all(orderIds.map((id) => insertDummyOrder(id)))

    const results = await Promise.all(
      orderIds.map((orderId) =>
        uow.run((tx) => repo.reserve(tx, orderId, [{ variantId, quantity: 1 }])),
      ),
    )

    const successes = results.filter((r) => r.ok)
    const failures = results.filter((r) => !r.ok)

    expect(successes.length).toBe(10)
    expect(failures.length).toBe(40)
    for (const f of failures) {
      if (!f.ok) expect(f.error.code).toBe('OUT_OF_STOCK')
    }

    const levelRows = await db
      .select()
      .from(schema.inventoryLevels)
      .where(eq(schema.inventoryLevels.variantId, variantId))
    expect(levelRows[0]?.onHand).toBe(10)
    expect(levelRows[0]?.reserved).toBe(10)
  })

  it('T-INV-01 (multi-lignes croisées) : 20 réservations parallèles [A,B] vs [B,A] sans deadlock et tout-ou-rien', async () => {
    const varA = uuidv7()
    const varB = uuidv7()
    await repo.ensureLevel(varA, `NMP-A-${varA.slice(-6)}`)
    await repo.ensureLevel(varB, `NMP-B-${varB.slice(-6)}`)

    await service.recordProductionBatch({
      variantId: varA,
      lotCode: `LOT-A-${varA.slice(-6)}`,
      quantity: 10,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-test',
    })
    await service.recordProductionBatch({
      variantId: varB,
      lotCode: `LOT-B-${varB.slice(-6)}`,
      quantity: 6,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-test',
    })

    const orderIds = Array.from({ length: 20 }, () => uuidv7())
    await Promise.all(orderIds.map((id) => insertDummyOrder(id)))

    const results = await Promise.all(
      orderIds.map((orderId, idx) =>
        uow.run((tx) =>
          repo.reserve(
            tx,
            orderId,
            idx % 2 === 0
              ? [
                  { variantId: varA, quantity: 1 },
                  { variantId: varB, quantity: 1 },
                ]
              : [
                  { variantId: varB, quantity: 1 },
                  { variantId: varA, quantity: 1 },
                ],
          ),
        ),
      ),
    )

    // B est le facteur limitant (6 unités) => exactement 6 succès, et A n'a que 6 réservés (tout-ou-rien grâce au SAVEPOINT)
    expect(results.filter((r) => r.ok).length).toBe(6)
    const avail = await service.getAvailability([varA, varB])
    expect(avail.get(varA)?.reserved).toBe(6)
    expect(avail.get(varA)?.available).toBe(4)
    expect(avail.get(varB)?.reserved).toBe(6)
    expect(avail.get(varB)?.available).toBe(0)
  })

  it('T-INV-02 : invariant du journal (Σ deltas = niveaux) après scénarios mixtes + outbox', async () => {
    const variantId = uuidv7()
    await repo.ensureLevel(variantId, `NMP-MIX-${variantId.slice(-6)}`)

    // 1. Fabrication +20 (0 -> 20 => stock.replenished + stock.availability_changed)
    const p = await service.recordProductionBatch({
      variantId,
      lotCode: `LOT-MIX-${variantId.slice(-6)}`,
      quantity: 20,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-1',
    })
    expect(p.ok).toBe(true)

    const orderId = uuidv7()
    await insertDummyOrder(orderId)

    // 2. Réservation 5
    const r = await uow.run((tx) => repo.reserve(tx, orderId, [{ variantId, quantity: 5 }]))
    expect(r.ok).toBe(true)

    // 3. Libération 2
    await uow.run((tx) =>
      repo.release(tx, orderId, [{ variantId, quantity: 2 }], { type: 'admin', id: 'admin-1' }),
    )

    // 4. Expédition 3 (on_hand: 20->17, reserved: 3->0)
    await uow.run((tx) =>
      repo.dispatch(tx, orderId, [{ variantId, quantity: 3 }], { type: 'admin', id: 'admin-1' }),
    )

    // 5. Retour en stock +1 (on_hand: 17->18)
    await uow.run((tx) =>
      repo.restockReturn(tx, orderId, [{ variantId, quantity: 1 }], {
        type: 'admin',
        id: 'admin-1',
      }),
    )

    // 6. Inventaire physique compté à 16 (delta -2)
    const adj = await service.adjustStock({
      variantId,
      countedOnHand: 16,
      reason: 'Inventaire physique fin de journée',
      actor: { type: 'admin', id: 'admin-1' },
    })
    expect(adj.ok).toBe(true)

    // 7. Casse / perte 2 (on_hand: 16->14)
    const loss = await service.recordLoss({
      variantId,
      quantity: 2,
      reason: '2 pots cassés à l’atelier',
      actor: { type: 'admin', id: 'admin-1' },
    })
    expect(loss.ok).toBe(true)

    const avail = await service.getAvailability([variantId])
    expect(avail.get(variantId)?.onHand).toBe(14)
    expect(avail.get(variantId)?.reserved).toBe(0)

    // Vérification exacte de la réconciliation pour cette variante
    const sumRes = await db.execute<{ sum_oh: number; sum_res: number }>(sql`
      SELECT COALESCE(SUM(on_hand_delta), 0)::int AS sum_oh,
             COALESCE(SUM(reserved_delta), 0)::int AS sum_res
        FROM commerce.stock_movements
       WHERE variant_id = ${variantId}
    `)
    expect(sumRes.rows[0]?.sum_oh).toBe(14)
    expect(sumRes.rows[0]?.sum_res).toBe(0)

    const discrepancies = await service.reconcile()
    expect(discrepancies.filter((d) => d.variantId === variantId)).toEqual([])

    const outbox = await db
      .select()
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.aggregateId, variantId))
    const eventTypes = outbox.map((e) => e.eventType)
    expect(eventTypes).toContain('stock.replenished')
    expect(eventTypes).toContain('stock.availability_changed')
  })

  it("T-INV-04 : refuse une correction d'inventaire sous la quantité réservée ou sans motif", async () => {
    const variantId = uuidv7()
    await repo.ensureLevel(variantId, `NMP-ADJ-${variantId.slice(-6)}`)

    await service.recordProductionBatch({
      variantId,
      lotCode: `LOT-ADJ-${variantId.slice(-6)}`,
      quantity: 8,
      producedOn: '2026-12-08',
      createdByAdminId: 'admin-1',
    })

    const orderId = uuidv7()
    await insertDummyOrder(orderId)
    await uow.run((tx) => repo.reserve(tx, orderId, [{ variantId, quantity: 5 }]))

    const belowReserved = await service.adjustStock({
      variantId,
      countedOnHand: 4,
      reason: 'Erreur comptage',
      actor: { type: 'admin', id: 'admin-1' },
    })
    expect(belowReserved.ok).toBe(false)
    if (!belowReserved.ok) expect(belowReserved.error.code).toBe('VALIDATION_ERROR')

    const missingReason = await service.adjustStock({
      variantId,
      countedOnHand: 7,
      reason: '   ',
      actor: { type: 'admin', id: 'admin-1' },
    })
    expect(missingReason.ok).toBe(false)

    // Vérifie que on_hand est resté intact à 8
    const avail = await service.getAvailability([variantId])
    expect(avail.get(variantId)?.onHand).toBe(8)
    expect(avail.get(variantId)?.reserved).toBe(5)
  })
})
