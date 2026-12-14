import type { DomainError, Result } from '@/modules/shared'
import type { ProductReviewRecord, ReviewStatus } from '../domain/review-types'

export interface CreateReviewInput {
  readonly id: string
  readonly productId: string
  readonly variantId: string
  readonly orderId: string
  readonly customerUserId: string | null
  readonly authorDisplayName: string
  readonly rating: number
  readonly title: string | null
  readonly comment: string
  readonly now: Date
}

export interface ReviewRepository {
  findByOrderAndProduct(orderId: string, productId: string): Promise<ProductReviewRecord | null>
  findById(id: string): Promise<ProductReviewRecord | null>
  create(input: CreateReviewInput): Promise<Result<ProductReviewRecord, DomainError>>
  moderate(input: {
    readonly id: string
    readonly status: 'published' | 'rejected'
    readonly moderationNote: string | null
    readonly adminId: string
    readonly now: Date
  }): Promise<Result<ProductReviewRecord, DomainError>>
  listPublishedByProduct(productId: string): Promise<ProductReviewRecord[]>
  listForModeration(status?: ReviewStatus): Promise<ProductReviewRecord[]>
}
