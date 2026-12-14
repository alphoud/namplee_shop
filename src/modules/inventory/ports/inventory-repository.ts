import type { DomainError, Result, TransactionContext } from '@/modules/shared'

export interface StockLine {
  readonly variantId: string
  readonly quantity: number
}

export interface Availability {
  readonly variantId: string
  readonly onHand: number
  readonly reserved: number
  readonly available: number
  readonly lowStockThreshold: number
  readonly status: 'in_stock' | 'low_stock' | 'out_of_stock'
}

export interface NewProductionBatch {
  readonly variantId: string
  readonly lotCode: string
  readonly quantity: number
  readonly producedOn: string
  readonly bestBefore?: string | null
  readonly paoMonths?: number | null
  readonly notes?: string | null
  readonly createdByAdminId: string
}

export interface StockActor {
  readonly type: 'admin' | 'customer' | 'system'
  readonly id?: string | null
}

export interface ReconciliationDiscrepancy {
  readonly variantId: string
  readonly sku: string
  readonly expectedOnHand: number
  readonly actualOnHand: number
  readonly expectedReserved: number
  readonly actualReserved: number
}

export type ReserveResult = Result<
  ReadonlyArray<{ readonly variantId: string; readonly availableAfter: number }>,
  DomainError
>

export interface InventoryRepository {
  reserve(tx: TransactionContext, orderId: string, lines: StockLine[]): Promise<ReserveResult>
  release(tx: TransactionContext, orderId: string, lines: StockLine[], actor: StockActor): Promise<void>
  dispatch(tx: TransactionContext, orderId: string, lines: StockLine[], actor: StockActor): Promise<void>
  restockReturn(tx: TransactionContext, orderId: string, lines: StockLine[], actor: StockActor): Promise<void>
  recordProduction(tx: TransactionContext, batch: NewProductionBatch): Promise<Result<{ readonly batchId: string }, DomainError>>
  adjust(
    tx: TransactionContext,
    variantId: string,
    countedOnHand: number,
    reason: string,
    actor: StockActor,
  ): Promise<Result<void, DomainError>>
  recordLoss(
    tx: TransactionContext,
    variantId: string,
    quantity: number,
    reason: string,
    actor: StockActor,
  ): Promise<Result<void, DomainError>>
  getAvailability(variantIds: string[], defaultLowThreshold?: number): Promise<Map<string, Availability>>
  ensureLevel(variantId: string, sku: string): Promise<void>
  reconcileAll(): Promise<ReconciliationDiscrepancy[]>
}
