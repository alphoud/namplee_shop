import type { Locale, Money } from '@/modules/shared'

export type ProductStatus = 'draft' | 'active' | 'archived'
export type VariantStatus = 'active' | 'archived'

export interface SellableVariant {
  readonly variantId: string
  readonly productId: string
  readonly sku: string
  readonly productName: string
  readonly formatLabel: string
  readonly price: Money
  readonly productStatus: ProductStatus
  readonly variantStatus: VariantStatus
}

export interface ProductQuery {
  readonly forWhom?: string
  readonly need?: string
  readonly includeOutOfStock?: boolean
  readonly search?: string
}

export interface ProductSummary {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly tagline: string
  readonly isNew: boolean
  readonly merchPosition: number
  readonly defaultVariantId: string | null
  readonly minPrice: Money | null
  readonly primaryImageUrl: string | null
  readonly primaryImageAlt: string | null
}

export interface ProductDetail extends ProductSummary {
  readonly shortDescription: string
  readonly description: string
  readonly forWhom: string[]
  readonly needs: string[]
  readonly benefits: string[]
  readonly usage: string
  readonly precautions: string
  readonly storageAdvice: string | null
  readonly scent: string | null
  readonly texture: string | null
  readonly madeIn: string
  readonly compositionComplete: boolean
  readonly variants: ReadonlyArray<{
    readonly id: string
    readonly sku: string
    readonly formatLabel: string
    readonly packaging: string
    readonly netQuantity: number | null
    readonly unit: 'g' | 'ml'
    readonly price: Money
    readonly compareAtPrice: Money | null
    readonly isDefault: boolean
  }>
}

export interface CatalogReader {
  getSellableVariants(ids: string[]): Promise<SellableVariant[]>
  listProducts(query: ProductQuery, locale: Locale): Promise<ProductSummary[]>
  getProductBySlug(slug: string, locale: Locale): Promise<ProductDetail | null>
}
