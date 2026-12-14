import type { DomainError, Result, UnitOfWork } from '@/modules/shared'
import type {
  Availability,
  InventoryRepository,
  NewProductionBatch,
  ReconciliationDiscrepancy,
  StockActor,
} from '../ports/inventory-repository'

export class InventoryService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: InventoryRepository,
  ) {}

  public async recordProductionBatch(
    batch: NewProductionBatch,
  ): Promise<Result<{ readonly batchId: string }, DomainError>> {
    return this.uow.run((tx) => this.repo.recordProduction(tx, batch))
  }

  public async adjustStock(input: {
    readonly variantId: string
    readonly countedOnHand: number
    readonly reason: string
    readonly actor: StockActor
  }): Promise<Result<void, DomainError>> {
    return this.uow.run((tx) =>
      this.repo.adjust(tx, input.variantId, input.countedOnHand, input.reason, input.actor),
    )
  }

  public async recordLoss(input: {
    readonly variantId: string
    readonly quantity: number
    readonly reason: string
    readonly actor: StockActor
  }): Promise<Result<void, DomainError>> {
    return this.uow.run((tx) =>
      this.repo.recordLoss(tx, input.variantId, input.quantity, input.reason, input.actor),
    )
  }

  public async getAvailability(
    variantIds: string[],
    defaultLowThreshold = 5,
  ): Promise<Map<string, Availability>> {
    return this.repo.getAvailability(variantIds, defaultLowThreshold)
  }

  public async reconcile(): Promise<ReconciliationDiscrepancy[]> {
    return this.repo.reconcileAll()
  }
}
