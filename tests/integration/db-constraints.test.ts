import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

let pool: Pool

async function expectPgErrorCode(fn: () => Promise<unknown>, expectedCode: string): Promise<void> {
  try {
    await fn()
    throw new Error(`Attendu une erreur PostgreSQL ${expectedCode}, mais la requête a réussi.`)
  } catch (error) {
    const pgErr = error as { code?: string; message?: string }
    expect(pgErr.code, pgErr.message).toBe(expectedCode)
  }
}

describe('Contraintes SQL & Invariants PostgreSQL 17 (T-INV-03, T-ORD-03, T-LEG-01)', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: testDbUrl })
    await pool.query('SELECT 1')
  })

  afterAll(async () => {
    await pool.end()
  })

  it('T-INV-03 : refuse reserved > on_hand, on_hand < 0 et toute mutation sur stock_movements', async () => {
    const variantId = uuidv7()
    const sku = `TEST-SKU-${variantId.slice(-8)}`

    await pool.query(
      `INSERT INTO commerce.inventory_levels (variant_id, sku, on_hand, reserved) VALUES ($1, $2, 5, 2)`,
      [variantId, sku],
    )

    // reserved > on_hand -> 23514 (check_violation)
    await expectPgErrorCode(
      () =>
        pool.query(`UPDATE commerce.inventory_levels SET reserved = 6 WHERE variant_id = $1`, [
          variantId,
        ]),
      '23514',
    )

    // on_hand < 0 -> 23514
    await expectPgErrorCode(
      () =>
        pool.query(
          `UPDATE commerce.inventory_levels SET on_hand = -1, reserved = 0 WHERE variant_id = $1`,
          [variantId],
        ),
      '23514',
    )

    // Append-only sur stock_movements (UPDATE et DELETE interdits par trigger -> 55000)
    const movementId = uuidv7()
    await pool.query(
      `INSERT INTO commerce.stock_movements (id, variant_id, kind, on_hand_delta, reserved_delta, actor_type)
       VALUES ($1, $2, 'production', 5, 0, 'admin')`,
      [movementId, variantId],
    )

    await expectPgErrorCode(
      () =>
        pool.query(`UPDATE commerce.stock_movements SET on_hand_delta = 10 WHERE id = $1`, [
          movementId,
        ]),
      '55000',
    )

    await expectPgErrorCode(
      () => pool.query(`DELETE FROM commerce.stock_movements WHERE id = $1`, [movementId]),
      '55000',
    )
  })

  it("T-ORD-03 (garde SQL) : refuse status='out_for_delivery' sans recipient_confirmed_at", async () => {
    const orderId = uuidv7()
    const idemKey = uuidv7()
    const orderNumber = `NMP-TEST-${orderId.slice(-6)}`
    const now = new Date().toISOString()

    await expectPgErrorCode(
      () =>
        pool.query(
          `INSERT INTO commerce.orders (
            id, order_number, channel, status,
            buyer_name, buyer_phone_e164, buyer_country_code,
            is_for_someone_else, recipient_name, recipient_phone_e164,
            delivery_zone_id, delivery_zone_name, delivery_commune, delivery_neighborhood, delivery_landmark,
            buyer_confirmed_at, buyer_confirmation_method, recipient_confirmed_at, confirmation_expires_at,
            payer, payment_method, payment_timing, payment_status,
            subtotal_xof, discount_xof, shipping_fee_xof, tax_included_xof, total_xof, pricing_snapshot,
            terms_version, privacy_version, accepted_terms_at, idempotency_key, request_fingerprint, placed_at
          ) VALUES (
            $1, $2, 'web', 'out_for_delivery',
            'Awa Diop', '+221771234567', 'SN',
            true, 'Fatou Fall', '+221781234567',
            'DKR', 'Dakar ville', 'Plateau', 'Plateau', 'Près de la place',
            $3, 'link', NULL, $3,
            'recipient', 'cash_on_delivery', 'on_delivery', 'unpaid',
            5000, 0, 1000, 0, 6000, '{}'::jsonb,
            '1.0.0', '1.0.0', $3, $4, 'fp-test', $3
          )`,
          [orderId, orderNumber, now, idemKey],
        ),
      '23514',
    )
  })

  it("T-LEG-01 (garde SQL) : interdit type='invoice' sans NINEA dans seller_snapshot mais accepte order_receipt", async () => {
    const orderId = uuidv7()
    const idemKey = uuidv7()
    const orderNumber = `NMP-LEG-${orderId.slice(-6)}`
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
        'Awa Diop', '+221771234567', 'SN',
        false, 'Awa Diop', '+221771234567',
        'DKR', 'Dakar ville', 'Plateau', 'Plateau', 'Face pharmacie',
        $3,
        'buyer', 'cash_on_delivery', 'on_delivery', 'unpaid',
        6000, 0, 1000, 0, 7000, '{}'::jsonb,
        '1.0.0', '1.0.0', $3, $4, 'fp-leg', $3
      )`,
      [orderId, orderNumber, now, idemKey],
    )

    // Facture sans NINEA -> refusée (23514)
    await expectPgErrorCode(
      () =>
        pool.query(
          `INSERT INTO commerce.commercial_documents (
            id, order_id, type, number, issued_at,
            seller_snapshot, buyer_snapshot, lines_snapshot, totals_snapshot, legal_mentions
          ) VALUES ($1, $2, 'invoice', $3, $4, '{"trade_name":"Namp''lee"}'::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb, 'Mentions')`,
          [uuidv7(), orderId, `FAC-2026-${orderId.slice(-5)}`, now],
        ),
      '23514',
    )

    // Reçu de commande sans NINEA -> accepté
    const receiptId = uuidv7()
    await pool.query(
      `INSERT INTO commerce.commercial_documents (
        id, order_id, type, number, issued_at,
        seller_snapshot, buyer_snapshot, lines_snapshot, totals_snapshot, legal_mentions
      ) VALUES ($1, $2, 'order_receipt', $3, $4, '{"trade_name":"Namp''lee"}'::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb, 'Mentions')`,
      [receiptId, orderId, `REC-2026-${orderId.slice(-5)}`, now],
    )

    // Facture avec NINEA non vide -> acceptée
    const invoiceId = uuidv7()
    await pool.query(
      `INSERT INTO commerce.commercial_documents (
        id, order_id, type, number, issued_at,
        seller_snapshot, buyer_snapshot, lines_snapshot, totals_snapshot, legal_mentions
      ) VALUES ($1, $2, 'invoice', $3, $4, '{"trade_name":"Namp''lee","ninea":"009876543"}'::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::jsonb, 'Mentions')`,
      [invoiceId, orderId, `FAC-2026-OK-${orderId.slice(-5)}`, now],
    )

    const res = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM commerce.commercial_documents WHERE order_id = $1`,
      [orderId],
    )
    expect(Number(res.rows[0]?.count)).toBe(2)
  })
})
