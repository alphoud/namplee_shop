import { and, eq, inArray, sql } from 'drizzle-orm'
import {
  computeAvailability,
  validateInventoryAdjustment,
  validateStockLoss,
  type Availability,
  type InventoryRepository,
  type NewProductionBatch,
  type ReconciliationDiscrepancy,
  type ReserveResult,
  type StockActor,
  type StockLine,
} from '@/modules/inventory'
import {
  domainError,
  err,
  ok,
  uuidv7,
  type DomainError,
  type Result,
  type TransactionContext,
} from '@/modules/shared'
import type { CommerceDb } from '../client'
import {
  auditLog,
  inventoryLevels,
  outboxEvents,
  productionBatches,
  stockMovements,
} from '../schema'
import { unwrapDrizzleTx, type DrizzleTx } from '../unit-of-work'

function mergeAndSortLines(lines: ReadonlyArray<StockLine>): StockLine[] {
  const byVariant = new Map<string, number>()
  for (const line of lines) {
    byVariant.set(line.variantId, (byVariant.get(line.variantId) ?? 0) + line.quantity)
  }
  return Array.from(byVariant.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([variantId, quantity]) => ({ variantId, quantity }))
}

async function emitAvailabilityOutboxIfChanged(
  tx: DrizzleTx,
  variantId: string,
  prev: Availability,
  next: Availability,
): Promise<void> {
  if (prev.status !== next.status) {
    await tx.insert(outboxEvents).values({
      id: uuidv7(),
      eventType: 'stock.availability_changed',
      aggregateType: 'variant',
      aggregateId: variantId,
      payload: {
        variantId,
        previousStatus: prev.status,
        newStatus: next.status,
        available: next.available,
      },
      status: 'pending',
    })
  }

  if (prev.available === 0 && next.available > 0) {
    await tx.insert(outboxEvents).values({
      id: uuidv7(),
      eventType: 'stock.replenished',
      aggregateType: 'variant',
      aggregateId: variantId,
      payload: {
        variantId,
        available: next.available,
      },
      status: 'pending',
    })
  }
}

export class DrizzleInventoryRepository implements InventoryRepository {
  constructor(
    private readonly db: CommerceDb,
    private readonly defaultLowThreshold = 5,
  ) {}

  public async ensureLevel(variantId: string, sku: string): Promise<void> {
    await this.db
      .insert(inventoryLevels)
      .values({
        variantId,
        sku,
        onHand: 0,
        reserved: 0,
        version: 0,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: inventoryLevels.variantId,
        set: {
          sku,
          updatedAt: new Date(),
        },
      })
  }

  public async getAvailability(
    variantIds: string[],
    defaultLowThreshold = this.defaultLowThreshold,
  ): Promise<Map<string, Availability>> {
    const result = new Map<string, Availability>()
    if (variantIds.length === 0) return result

    const uniqueIds = Array.from(new Set(variantIds))
    const rows = await this.db
      .select({
        variantId: inventoryLevels.variantId,
        onHand: inventoryLevels.onHand,
        reserved: inventoryLevels.reserved,
        lowStockThreshold: inventoryLevels.lowStockThreshold,
      })
      .from(inventoryLevels)
      .where(inArray(inventoryLevels.variantId, uniqueIds))

    for (const row of rows) {
      result.set(row.variantId, computeAvailability(row, defaultLowThreshold))
    }

    for (const id of uniqueIds) {
      if (!result.has(id)) {
        result.set(
          id,
          computeAvailability(
            { variantId: id, onHand: 0, reserved: 0, lowStockThreshold: null },
            defaultLowThreshold,
          ),
        )
      }
    }

    return result
  }

  /**
   * Réservation atomique tout-ou-rien (§8.3 étape 6) :
   * - Tri global par variantId croissant (élimine les deadlocks multi-lignes).
   * - SAVEPOINT pour garantir l'annulation des lignes précédentes en cas de rupture sur la Nième ligne.
   * - UPDATE conditionnel WHERE on_hand - reserved >= qty réévalué sous verrou en READ COMMITTED.
   */
  public async reserve(
    txCtx: TransactionContext,
    orderId: string,
    lines: StockLine[],
  ): Promise<ReserveResult> {
    const tx = unwrapDrizzleTx(txCtx)
    const sorted = mergeAndSortLines(lines)
    if (sorted.length === 0) {
      return err(domainError('VALIDATION_ERROR', 'Aucune ligne de stock à réserver.'))
    }

    await tx.execute(sql`SAVEPOINT sp_inventory_reserve`)

    const reservedOutcomes: Array<{ readonly variantId: string; readonly availableAfter: number }> =
      []

    for (const line of sorted) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT sp_inventory_reserve`)
        return err(
          domainError('VALIDATION_ERROR', 'Quantité de réservation invalide.', {
            variant_id: line.variantId,
          }),
        )
      }

      const updated = await tx.execute<{
        on_hand: number
        reserved: number
        low_stock_threshold: number | null
      }>(sql`
        UPDATE commerce.inventory_levels
           SET reserved = reserved + ${line.quantity},
               version = version + 1,
               updated_at = now()
         WHERE variant_id = ${line.variantId}
           AND on_hand - reserved >= ${line.quantity}
        RETURNING on_hand, reserved, low_stock_threshold
      `)

      const row = updated.rows[0]
      if (!row) {
        await tx.execute(sql`ROLLBACK TO SAVEPOINT sp_inventory_reserve`)
        const current = await tx
          .select({
            onHand: inventoryLevels.onHand,
            reserved: inventoryLevels.reserved,
          })
          .from(inventoryLevels)
          .where(eq(inventoryLevels.variantId, line.variantId))
          .limit(1)

        const avail = current[0] ? Math.max(0, current[0].onHand - current[0].reserved) : 0
        return err(
          domainError('OUT_OF_STOCK', 'Stock insuffisant pour cet article.', {
            variant_id: line.variantId,
            available: avail,
          }),
        )
      }

      const prev = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand,
          reserved: row.reserved - line.quantity,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )
      const next = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand,
          reserved: row.reserved,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )

      await tx.insert(stockMovements).values({
        id: uuidv7(),
        variantId: line.variantId,
        kind: 'reservation',
        onHandDelta: 0,
        reservedDelta: line.quantity,
        orderId,
        actorType: 'customer',
      })

      await emitAvailabilityOutboxIfChanged(tx, line.variantId, prev, next)
      reservedOutcomes.push({ variantId: line.variantId, availableAfter: next.available })
    }

    await tx.execute(sql`RELEASE SAVEPOINT sp_inventory_reserve`)
    return ok(reservedOutcomes)
  }

  public async release(
    txCtx: TransactionContext,
    orderId: string,
    lines: StockLine[],
    actor: StockActor,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    const sorted = mergeAndSortLines(lines)

    for (const line of sorted) {
      const updated = await tx.execute<{
        on_hand: number
        reserved: number
        low_stock_threshold: number | null
      }>(sql`
        UPDATE commerce.inventory_levels
           SET reserved = reserved - ${line.quantity},
               version = version + 1,
               updated_at = now()
         WHERE variant_id = ${line.variantId}
           AND reserved >= ${line.quantity}
        RETURNING on_hand, reserved, low_stock_threshold
      `)

      const row = updated.rows[0]
      if (!row) {
        throw new Error(
          `Impossible de libérer ${line.quantity} unité(s) réservée(s) pour la variante ${line.variantId}.`,
        )
      }

      const prev = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand,
          reserved: row.reserved + line.quantity,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )
      const next = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand,
          reserved: row.reserved,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )

      await tx.insert(stockMovements).values({
        id: uuidv7(),
        variantId: line.variantId,
        kind: 'reservation_release',
        onHandDelta: 0,
        reservedDelta: -line.quantity,
        orderId,
        actorType: actor.type,
        actorId: actor.id ?? null,
      })

      await emitAvailabilityOutboxIfChanged(tx, line.variantId, prev, next)
    }
  }

  public async dispatch(
    txCtx: TransactionContext,
    orderId: string,
    lines: StockLine[],
    actor: StockActor,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    const sorted = mergeAndSortLines(lines)

    for (const line of sorted) {
      const updated = await tx.execute<{ variant_id: string }>(sql`
        UPDATE commerce.inventory_levels
           SET on_hand = on_hand - ${line.quantity},
               reserved = reserved - ${line.quantity},
               version = version + 1,
               updated_at = now()
         WHERE variant_id = ${line.variantId}
           AND on_hand >= ${line.quantity}
           AND reserved >= ${line.quantity}
        RETURNING variant_id
      `)

      if (!updated.rows[0]) {
        throw new Error(
          `Impossible de décompter à l'expédition ${line.quantity} unité(s) pour la variante ${line.variantId}.`,
        )
      }

      await tx.insert(stockMovements).values({
        id: uuidv7(),
        variantId: line.variantId,
        kind: 'dispatch',
        onHandDelta: -line.quantity,
        reservedDelta: -line.quantity,
        orderId,
        actorType: actor.type,
        actorId: actor.id ?? null,
      })
    }
  }

  public async restockReturn(
    txCtx: TransactionContext,
    orderId: string,
    lines: StockLine[],
    actor: StockActor,
  ): Promise<void> {
    const tx = unwrapDrizzleTx(txCtx)
    const sorted = mergeAndSortLines(lines)

    for (const line of sorted) {
      const updated = await tx.execute<{
        on_hand: number
        reserved: number
        low_stock_threshold: number | null
      }>(sql`
        UPDATE commerce.inventory_levels
           SET on_hand = on_hand + ${line.quantity},
               version = version + 1,
               updated_at = now()
         WHERE variant_id = ${line.variantId}
        RETURNING on_hand, reserved, low_stock_threshold
      `)

      const row = updated.rows[0]
      if (!row) {
        throw new Error(`Variante ${line.variantId} introuvable dans inventory_levels.`)
      }

      const prev = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand - line.quantity,
          reserved: row.reserved,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )
      const next = computeAvailability(
        {
          variantId: line.variantId,
          onHand: row.on_hand,
          reserved: row.reserved,
          lowStockThreshold: row.low_stock_threshold,
        },
        this.defaultLowThreshold,
      )

      await tx.insert(stockMovements).values({
        id: uuidv7(),
        variantId: line.variantId,
        kind: 'return_restock',
        onHandDelta: line.quantity,
        reservedDelta: 0,
        orderId,
        actorType: actor.type,
        actorId: actor.id ?? null,
      })

      await emitAvailabilityOutboxIfChanged(tx, line.variantId, prev, next)
    }
  }

  public async recordProduction(
    txCtx: TransactionContext,
    batch: NewProductionBatch,
  ): Promise<Result<{ readonly batchId: string }, DomainError>> {
    if (!Number.isSafeInteger(batch.quantity) || batch.quantity <= 0) {
      return err(
        domainError('VALIDATION_ERROR', 'La quantité fabriquée doit être un entier positif.'),
      )
    }

    const tx = unwrapDrizzleTx(txCtx)
    const locked = await tx.execute<{
      on_hand: number
      reserved: number
      low_stock_threshold: number | null
    }>(sql`
      SELECT on_hand, reserved, low_stock_threshold
        FROM commerce.inventory_levels
       WHERE variant_id = ${batch.variantId}
       FOR UPDATE
    `)

    const current = locked.rows[0]
    if (!current) {
      return err(
        domainError('NOT_FOUND', 'Niveau de stock introuvable pour cette variante.', {
          variantId: batch.variantId,
        }),
      )
    }

    const batchId = uuidv7()
    await tx.insert(productionBatches).values({
      id: batchId,
      variantId: batch.variantId,
      lotCode: batch.lotCode,
      quantity: batch.quantity,
      producedOn: batch.producedOn,
      bestBefore: batch.bestBefore ?? null,
      paoMonths: batch.paoMonths ?? null,
      notes: batch.notes ?? null,
      createdByAdminId: batch.createdByAdminId,
    })

    const nextOnHand = current.on_hand + batch.quantity
    await tx
      .update(inventoryLevels)
      .set({
        onHand: nextOnHand,
        version: sql`${inventoryLevels.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(inventoryLevels.variantId, batch.variantId))

    await tx.insert(stockMovements).values({
      id: uuidv7(),
      variantId: batch.variantId,
      kind: 'production',
      onHandDelta: batch.quantity,
      reservedDelta: 0,
      batchId,
      actorType: 'admin',
      actorId: batch.createdByAdminId,
      reason: batch.notes ?? null,
    })

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorType: 'admin',
      actorId: batch.createdByAdminId,
      action: 'inventory.production_recorded',
      entityType: 'production_batch',
      entityId: batchId,
      diff: {
        variantId: batch.variantId,
        lotCode: batch.lotCode,
        quantity: batch.quantity,
        onHandBefore: current.on_hand,
        onHandAfter: nextOnHand,
      },
    })

    const prev = computeAvailability(
      {
        variantId: batch.variantId,
        onHand: current.on_hand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )
    const next = computeAvailability(
      {
        variantId: batch.variantId,
        onHand: nextOnHand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )

    await emitAvailabilityOutboxIfChanged(tx, batch.variantId, prev, next)
    return ok({ batchId })
  }

  public async adjust(
    txCtx: TransactionContext,
    variantId: string,
    countedOnHand: number,
    reason: string,
    actor: StockActor,
  ): Promise<Result<void, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const locked = await tx.execute<{
      on_hand: number
      reserved: number
      low_stock_threshold: number | null
    }>(sql`
      SELECT on_hand, reserved, low_stock_threshold
        FROM commerce.inventory_levels
       WHERE variant_id = ${variantId}
       FOR UPDATE
    `)

    const current = locked.rows[0]
    if (!current) {
      return err(domainError('NOT_FOUND', 'Variante introuvable en stock.', { variantId }))
    }

    const validation = validateInventoryAdjustment(
      current.on_hand,
      current.reserved,
      countedOnHand,
      reason,
    )
    if (!validation.ok) {
      return validation
    }

    const { delta } = validation.value
    if (delta === 0) {
      return ok(undefined)
    }

    await tx
      .update(inventoryLevels)
      .set({
        onHand: countedOnHand,
        version: sql`${inventoryLevels.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(inventoryLevels.variantId, variantId)))

    await tx.insert(stockMovements).values({
      id: uuidv7(),
      variantId,
      kind: 'adjustment',
      onHandDelta: delta,
      reservedDelta: 0,
      actorType: actor.type,
      actorId: actor.id ?? null,
      reason: reason.trim(),
    })

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorType: actor.type,
      actorId: actor.id ?? null,
      action: 'inventory.adjusted',
      entityType: 'inventory_level',
      entityId: variantId,
      diff: {
        onHandBefore: current.on_hand,
        onHandAfter: countedOnHand,
        delta,
        reason: reason.trim(),
      },
    })

    const prev = computeAvailability(
      {
        variantId,
        onHand: current.on_hand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )
    const next = computeAvailability(
      {
        variantId,
        onHand: countedOnHand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )

    await emitAvailabilityOutboxIfChanged(tx, variantId, prev, next)
    return ok(undefined)
  }

  public async recordLoss(
    txCtx: TransactionContext,
    variantId: string,
    quantity: number,
    reason: string,
    actor: StockActor,
  ): Promise<Result<void, DomainError>> {
    const tx = unwrapDrizzleTx(txCtx)
    const locked = await tx.execute<{
      on_hand: number
      reserved: number
      low_stock_threshold: number | null
    }>(sql`
      SELECT on_hand, reserved, low_stock_threshold
        FROM commerce.inventory_levels
       WHERE variant_id = ${variantId}
       FOR UPDATE
    `)

    const current = locked.rows[0]
    if (!current) {
      return err(domainError('NOT_FOUND', 'Variante introuvable en stock.', { variantId }))
    }

    const validation = validateStockLoss(current.on_hand, current.reserved, quantity, reason)
    if (!validation.ok) {
      return validation
    }

    const nextOnHand = current.on_hand - quantity
    await tx
      .update(inventoryLevels)
      .set({
        onHand: nextOnHand,
        version: sql`${inventoryLevels.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(inventoryLevels.variantId, variantId))

    await tx.insert(stockMovements).values({
      id: uuidv7(),
      variantId,
      kind: 'loss',
      onHandDelta: -quantity,
      reservedDelta: 0,
      actorType: actor.type,
      actorId: actor.id ?? null,
      reason: reason.trim(),
    })

    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorType: actor.type,
      actorId: actor.id ?? null,
      action: 'inventory.loss_recorded',
      entityType: 'inventory_level',
      entityId: variantId,
      diff: {
        onHandBefore: current.on_hand,
        onHandAfter: nextOnHand,
        lossQuantity: quantity,
        reason: reason.trim(),
      },
    })

    const prev = computeAvailability(
      {
        variantId,
        onHand: current.on_hand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )
    const next = computeAvailability(
      {
        variantId,
        onHand: nextOnHand,
        reserved: current.reserved,
        lowStockThreshold: current.low_stock_threshold,
      },
      this.defaultLowThreshold,
    )

    await emitAvailabilityOutboxIfChanged(tx, variantId, prev, next)
    return ok(undefined)
  }

  /**
   * Réconciliation nocturne (§6.3) :
   * Vérifie que pour chaque variante : on_hand = Σ on_hand_delta et reserved = Σ reserved_delta.
   */
  public async reconcileAll(): Promise<ReconciliationDiscrepancy[]> {
    const res = await this.db.execute<{
      variant_id: string
      sku: string
      actual_on_hand: number
      actual_reserved: number
      expected_on_hand: number
      expected_reserved: number
    }>(sql`
      SELECT
        il.variant_id,
        il.sku,
        il.on_hand AS actual_on_hand,
        il.reserved AS actual_reserved,
        COALESCE(SUM(sm.on_hand_delta), 0)::int AS expected_on_hand,
        COALESCE(SUM(sm.reserved_delta), 0)::int AS expected_reserved
      FROM commerce.inventory_levels il
      LEFT JOIN commerce.stock_movements sm ON sm.variant_id = il.variant_id
      GROUP BY il.variant_id, il.sku, il.on_hand, il.reserved
      HAVING il.on_hand <> COALESCE(SUM(sm.on_hand_delta), 0)
          OR il.reserved <> COALESCE(SUM(sm.reserved_delta), 0)
    `)

    return res.rows.map((r) => ({
      variantId: r.variant_id,
      sku: r.sku,
      actualOnHand: r.actual_on_hand,
      actualReserved: r.actual_reserved,
      expectedOnHand: r.expected_on_hand,
      expectedReserved: r.expected_reserved,
    }))
  }
}
