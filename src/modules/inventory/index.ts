export type {
  StockLine,
  Availability,
  NewProductionBatch,
  StockActor,
  ReconciliationDiscrepancy,
  ReserveResult,
  InventoryRepository,
} from './ports/inventory-repository'
export {
  computeAvailability,
  formatProductionLotCode,
  validateInventoryAdjustment,
  validateStockLoss,
  type RawInventoryLevel,
} from './domain/stock-rules'
export { InventoryService } from './application/inventory-service'
