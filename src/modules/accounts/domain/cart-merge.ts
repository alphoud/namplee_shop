import type { CartItemSource } from '@/modules/cart'

export interface MergeableCartLine {
  readonly variantId: string
  readonly quantity: number
  readonly addedVia: CartItemSource
}

/**
 * Fusion pure des lignes du panier invité dans le panier du compte client.
 * - Additionne les quantités pour une même variante.
 * - Plafonne chaque ligne à maxQtyPerLine.
 * - Conserve l'ordre stable (client d'abord, puis nouveautés invité).
 */
export function mergeCartLines(
  customerLines: ReadonlyArray<MergeableCartLine>,
  guestLines: ReadonlyArray<MergeableCartLine>,
  maxQtyPerLine: number,
): ReadonlyArray<MergeableCartLine> {
  const cap = Math.max(1, Math.floor(maxQtyPerLine))
  const byVariant = new Map<string, MergeableCartLine>()

  for (const line of customerLines) {
    if (line.quantity <= 0) continue
    const existing = byVariant.get(line.variantId)
    const nextQty = Math.min(cap, (existing?.quantity ?? 0) + line.quantity)
    byVariant.set(line.variantId, {
      variantId: line.variantId,
      quantity: nextQty,
      addedVia: existing?.addedVia ?? line.addedVia,
    })
  }

  for (const line of guestLines) {
    if (line.quantity <= 0) continue
    const existing = byVariant.get(line.variantId)
    const nextQty = Math.min(cap, (existing?.quantity ?? 0) + line.quantity)
    byVariant.set(line.variantId, {
      variantId: line.variantId,
      quantity: nextQty,
      addedVia: existing?.addedVia ?? line.addedVia,
    })
  }

  return Array.from(byVariant.values())
}
