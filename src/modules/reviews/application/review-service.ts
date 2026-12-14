import type { CatalogReader } from '@/modules/catalog'
import type { OrderRepository } from '@/modules/orders'
import {
  containsProhibitedMedicalClaim,
  domainError,
  err,
  parseBuyerPhone,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Result,
} from '@/modules/shared'
import {
  formatReviewerDisplayName,
  type ProductReviewRecord,
  type ProductReviewsSummary,
  type ReviewStatus,
} from '../domain/review-types'
import type { ReviewRepository } from '../ports/review-repository'

export class ReviewService {
  constructor(
    private readonly repo: ReviewRepository,
    private readonly orders: OrderRepository,
    private readonly catalog: CatalogReader,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  public async submitVerifiedReview(input: {
    readonly orderId?: string | null
    readonly orderNumber?: string | null
    readonly buyerPhone?: string | null
    readonly customerUserId?: string | null
    readonly productId: string
    readonly rating: number
    readonly title?: string | null
    readonly comment: string
  }): Promise<Result<ProductReviewRecord, DomainError>> {
    if (!Number.isSafeInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      return err(domainError('VALIDATION_ERROR', 'La note doit être un entier entre 1 et 5.'))
    }

    const comment = input.comment.trim()
    if (comment.length < 10 || comment.length > 800) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Votre avis doit contenir entre 10 et 800 caractères.',
        ),
      )
    }

    const title = input.title?.trim() ? input.title.trim() : null
    if (title && title.length > 120) {
      return err(domainError('VALIDATION_ERROR', 'Le titre ne peut pas dépasser 120 caractères.'))
    }

    // Garde réglementation cosmétique (§13.1)
    if (containsProhibitedMedicalClaim(`${title ?? ''} ${comment}`)) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          "Merci de partager votre ressenti cosmétique (texture, confort, parfum, hydratation) sans mentionner d'effet médical ou de guérison de maladie.",
        ),
      )
    }

    const order = input.orderId
      ? await this.orders.findById(input.orderId)
      : input.orderNumber
        ? await this.orders.findByOrderNumber(input.orderNumber.trim().toUpperCase())
        : null

    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    // Preuve de propriété (session cliente OU couple numéro commande + téléphone acheteur)
    let authorized = false
    if (input.customerUserId && order.customerUserId === input.customerUserId) {
      authorized = true
    } else if (input.orderNumber && input.buyerPhone) {
      const parsedPhone = parseBuyerPhone(input.buyerPhone)
      if (
        parsedPhone.ok &&
        order.orderNumber === input.orderNumber.trim().toUpperCase() &&
        parsedPhone.value.e164 === order.buyerPhoneE164
      ) {
        authorized = true
      }
    }

    if (!authorized) {
      return err(
        domainError(
          'FORBIDDEN',
          'Seule la personne ayant passé cette commande peut déposer un avis vérifié.',
        ),
      )
    }

    if (order.status !== 'delivered') {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Un avis vérifié ne peut être déposé qu’une fois la commande livrée.',
        ),
      )
    }

    // Vérifie que la commande contient bien une variante appartenant à productId
    const variantIds = order.items.map((i) => i.variantId)
    const variants = await this.catalog.getSellableVariants(variantIds)
    const matchedVariant = variants.find((v) => v.productId === input.productId)
    if (!matchedVariant) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Cet article ne figure pas dans la commande sélectionnée.',
        ),
      )
    }

    const existing = await this.repo.findByOrderAndProduct(order.id, input.productId)
    if (existing) {
      return err(
        domainError(
          'CONFLICT',
          'Vous avez déjà déposé un avis pour ce soin sur cette commande.',
        ),
      )
    }

    return this.repo.create({
      id: this.ids.uuidv7(),
      productId: input.productId,
      variantId: matchedVariant.variantId,
      orderId: order.id,
      customerUserId: input.customerUserId ?? order.customerUserId ?? null,
      authorDisplayName: formatReviewerDisplayName(order.buyerName),
      rating: input.rating,
      title,
      comment,
      now: this.clock.now(),
    })
  }

  public async moderateReview(input: {
    readonly reviewId: string
    readonly status: 'published' | 'rejected'
    readonly moderationNote?: string | null
    readonly adminId: string
  }): Promise<Result<ProductReviewRecord, DomainError>> {
    const existing = await this.repo.findById(input.reviewId)
    if (!existing) {
      return err(domainError('NOT_FOUND', 'Avis introuvable.'))
    }

    if (
      input.status === 'published' &&
      containsProhibitedMedicalClaim(`${existing.title ?? ''} ${existing.comment}`)
    ) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          'Publication refusée : cet avis contient une allégation médicale interdite (§13.1).',
        ),
      )
    }

    return this.repo.moderate({
      id: input.reviewId,
      status: input.status,
      moderationNote: input.moderationNote?.trim() || null,
      adminId: input.adminId,
      now: this.clock.now(),
    })
  }

  public async getPublishedReviewsSummary(productId: string): Promise<ProductReviewsSummary> {
    const reviews = await this.repo.listPublishedByProduct(productId)
    const publishedCount = reviews.length
    if (publishedCount === 0) {
      return { reviews: [], publishedCount: 0, averageRating: null }
    }
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0)
    const averageRating = Math.round((sum / publishedCount) * 10) / 10
    return { reviews, publishedCount, averageRating }
  }

  public async listForModeration(status?: ReviewStatus): Promise<ProductReviewRecord[]> {
    return this.repo.listForModeration(status)
  }
}
