import { and, desc, eq } from 'drizzle-orm'
import type {
  CreateReviewInput,
  ProductReviewRecord,
  ReviewRepository,
  ReviewStatus,
} from '@/modules/reviews'
import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { productReviews } from '../schema'

function mapRow(row: typeof productReviews.$inferSelect): ProductReviewRecord {
  return {
    id: row.id,
    productId: row.productId,
    variantId: row.variantId,
    orderId: row.orderId,
    customerUserId: row.customerUserId ?? null,
    authorDisplayName: row.authorDisplayName,
    rating: row.rating,
    title: row.title ?? null,
    comment: row.comment,
    status: row.status as ReviewStatus,
    moderationNote: row.moderationNote ?? null,
    moderatedByAdminId: row.moderatedByAdminId ?? null,
    moderatedAt: row.moderatedAt ?? null,
    verifiedPurchase: true,
    createdAt: row.createdAt,
  }
}

export class DrizzleReviewRepository implements ReviewRepository {
  constructor(private readonly db: CommerceDb) {}

  public async findByOrderAndProduct(
    orderId: string,
    productId: string,
  ): Promise<ProductReviewRecord | null> {
    const [row] = await this.db
      .select()
      .from(productReviews)
      .where(and(eq(productReviews.orderId, orderId), eq(productReviews.productId, productId)))
      .limit(1)
    return row ? mapRow(row) : null
  }

  public async findById(id: string): Promise<ProductReviewRecord | null> {
    const [row] = await this.db
      .select()
      .from(productReviews)
      .where(eq(productReviews.id, id))
      .limit(1)
    return row ? mapRow(row) : null
  }

  public async create(input: CreateReviewInput): Promise<Result<ProductReviewRecord, DomainError>> {
    try {
      const [row] = await this.db
        .insert(productReviews)
        .values({
          id: input.id,
          productId: input.productId,
          variantId: input.variantId,
          orderId: input.orderId,
          customerUserId: input.customerUserId,
          authorDisplayName: input.authorDisplayName,
          rating: input.rating,
          title: input.title,
          comment: input.comment,
          status: 'pending',
          verifiedPurchase: true,
          createdAt: input.now,
        })
        .returning()
      return ok(mapRow(row!))
    } catch (error) {
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ??
        (error as { cause?: { code?: string } })?.cause?.code
      if (pgCode === '23505') {
        return err(
          domainError(
            'CONFLICT',
            'Vous avez déjà déposé un avis pour ce soin sur cette commande.',
          ),
        )
      }
      throw error
    }
  }

  public async moderate(input: {
    readonly id: string
    readonly status: 'published' | 'rejected'
    readonly moderationNote: string | null
    readonly adminId: string
    readonly now: Date
  }): Promise<Result<ProductReviewRecord, DomainError>> {
    const [row] = await this.db
      .update(productReviews)
      .set({
        status: input.status,
        moderationNote: input.moderationNote,
        moderatedByAdminId: input.adminId,
        moderatedAt: input.now,
      })
      .where(eq(productReviews.id, input.id))
      .returning()

    if (!row) {
      return err(domainError('NOT_FOUND', 'Avis introuvable.'))
    }
    return ok(mapRow(row))
  }

  public async listPublishedByProduct(productId: string): Promise<ProductReviewRecord[]> {
    const rows = await this.db
      .select()
      .from(productReviews)
      .where(and(eq(productReviews.productId, productId), eq(productReviews.status, 'published')))
      .orderBy(desc(productReviews.createdAt))
      .limit(50)
    return rows.map(mapRow)
  }

  public async listForModeration(status?: ReviewStatus): Promise<ProductReviewRecord[]> {
    const query = status
      ? this.db
          .select()
          .from(productReviews)
          .where(eq(productReviews.status, status))
          .orderBy(desc(productReviews.createdAt))
          .limit(100)
      : this.db
          .select()
          .from(productReviews)
          .orderBy(desc(productReviews.createdAt))
          .limit(100)
    const rows = await query
    return rows.map(mapRow)
  }
}
