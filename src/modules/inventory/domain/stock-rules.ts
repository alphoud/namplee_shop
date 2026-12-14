import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'
import type { Availability } from '../ports/inventory-repository'

export interface RawInventoryLevel {
  readonly variantId: string
  readonly onHand: number
  readonly reserved: number
  readonly lowStockThreshold: number | null
}

export function computeAvailability(
  level: RawInventoryLevel,
  defaultLowThreshold = 5,
): Availability {
  const available = Math.max(0, level.onHand - level.reserved)
  const threshold = level.lowStockThreshold ?? defaultLowThreshold
  const status: Availability['status'] =
    available <= 0 ? 'out_of_stock' : available <= threshold ? 'low_stock' : 'in_stock'

  return {
    variantId: level.variantId,
    onHand: level.onHand,
    reserved: level.reserved,
    available,
    lowStockThreshold: threshold,
    status,
  }
}

/**
 * Format normatif de lot (§6.3) : NMP-<CODE>-<AAMMJJ>-<n>
 */
export function formatProductionLotCode(productCode: string, date: Date, sequence: number): string {
  const cleanCode = productCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (!cleanCode) {
    throw new Error('Code produit requis pour générer un code de lot.')
  }
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new Error('La séquence de lot doit être un entier >= 1.')
  }
  const yy = String(date.getUTCFullYear()).slice(-2)
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  return `NMP-${cleanCode}-${yy}${mm}${dd}-${sequence}`
}

/**
 * BR-STK-05 (§2.2) :
 * Une correction d'inventaire exige un motif et ne peut descendre sous la quantité réservée.
 */
export function validateInventoryAdjustment(
  currentOnHand: number,
  currentReserved: number,
  countedOnHand: number,
  reason: string,
): Result<{ readonly delta: number }, DomainError> {
  if (!reason.trim()) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        "Un motif est obligatoire pour toute correction d'inventaire (BR-STK-05).",
      ),
    )
  }

  if (!Number.isSafeInteger(countedOnHand) || countedOnHand < 0) {
    return err(
      domainError('VALIDATION_ERROR', 'La quantité comptée doit être un entier positif ou nul.'),
    )
  }

  if (countedOnHand < currentReserved) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        `Le stock compté (${countedOnHand}) ne peut pas être inférieur aux unités déjà réservées (${currentReserved}).`,
        { currentReserved, countedOnHand },
      ),
    )
  }

  return ok({ delta: countedOnHand - currentOnHand })
}

export function validateStockLoss(
  currentOnHand: number,
  currentReserved: number,
  lossQuantity: number,
  reason: string,
): Result<void, DomainError> {
  if (!reason.trim()) {
    return err(domainError('VALIDATION_ERROR', 'Un motif est obligatoire pour déclarer une perte.'))
  }
  if (!Number.isSafeInteger(lossQuantity) || lossQuantity <= 0) {
    return err(
      domainError('VALIDATION_ERROR', 'La quantité perdue doit être un entier strictement positif.'),
    )
  }
  const available = currentOnHand - currentReserved
  if (lossQuantity > available) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        `Impossible de déclarer une perte de ${lossQuantity} : seules ${available} unités sont disponibles (hors réservations).`,
        { available, lossQuantity },
      ),
    )
  }
  return ok(undefined)
}
