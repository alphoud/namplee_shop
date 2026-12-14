export type ReviewStatus = 'pending' | 'published' | 'rejected'

export interface ProductReviewRecord {
  readonly id: string
  readonly productId: string
  readonly variantId: string
  readonly orderId: string
  readonly customerUserId: string | null
  readonly authorDisplayName: string
  readonly rating: number
  readonly title: string | null
  readonly comment: string
  readonly status: ReviewStatus
  readonly moderationNote: string | null
  readonly moderatedByAdminId: string | null
  readonly moderatedAt: Date | null
  readonly verifiedPurchase: true
  readonly createdAt: Date
}

export interface ProductReviewsSummary {
  readonly reviews: ReadonlyArray<ProductReviewRecord>
  readonly publishedCount: number
  readonly averageRating: number | null
}

/**
 * Formate un nom complet en nom d'affichage public respectueux de la vie privée
 * (ex. « Mariama Sarr » -> « Mariama S. »).
 */
export function formatReviewerDisplayName(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0)
  if (parts.length === 0) return 'Cliente vérifiée'
  if (parts.length === 1) return parts[0]!
  const first = parts[0]!
  const lastInitial = parts[parts.length - 1]![0]?.toUpperCase() ?? ''
  return lastInitial ? `${first} ${lastInitial}.` : first
}
