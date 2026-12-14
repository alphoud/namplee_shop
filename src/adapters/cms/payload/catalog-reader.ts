import type { Payload } from 'payload'
import {
  sortProductsByAvailability,
  type AvailabilityBucket,
  type CatalogReader,
  type ProductDetail,
  type ProductQuery,
  type ProductStatus,
  type ProductSummary,
  type SellableVariant,
  type VariantStatus,
} from '@/modules/catalog'
import type { InventoryRepository } from '@/modules/inventory'
import { Money, type Locale } from '@/modules/shared'

interface RawProductDoc {
  id: string
  slug: string
  status: ProductStatus
  name: string
  tagline?: string | null
  short_description?: string | null
  description?: string | null
  for_whom?: string[] | null
  needs?: string[] | null
  benefits?: Array<{ text?: string | null }> | null
  usage?: string | null
  precautions?: string | null
  storage_advice?: string | null
  scent?: string | null
  texture?: string | null
  made_in?: string | null
  composition_complete?: boolean | null
  is_new?: boolean | null
  merch_position?: number | null
  gallery?: Array<string | { url?: string | null; alt?: string | null }> | null
  createdAt: string
}

interface RawVariantDoc {
  id: string
  product: string | { id: string; name?: string; status?: ProductStatus }
  sku: string
  format_label: string
  packaging: string
  net_quantity?: number | null
  unit?: 'g' | 'ml' | null
  price_xof: number
  compare_at_price_xof?: number | null
  is_default?: boolean | null
  position?: number | null
  status: VariantStatus
}

function getBestAvailabilityBucket(statuses: AvailabilityBucket[]): AvailabilityBucket {
  if (statuses.includes('in_stock')) return 'in_stock'
  if (statuses.includes('low_stock')) return 'low_stock'
  return 'out_of_stock'
}

export class PayloadCatalogReader implements CatalogReader {
  constructor(
    private readonly getPayloadInstance: () => Promise<Payload>,
    private readonly inventory: InventoryRepository,
  ) {}

  public async getSellableVariants(ids: string[]): Promise<SellableVariant[]> {
    if (ids.length === 0) return []
    const payload = await this.getPayloadInstance()

    const res = await payload.find({
      collection: 'product_variants',
      locale: 'fr',
      where: { id: { in: ids } },
      depth: 1,
      limit: ids.length,
      overrideAccess: true,
    })

    const docs = res.docs as unknown as RawVariantDoc[]
    return docs.map((v) => {
      const productObj = typeof v.product === 'object' && v.product !== null ? v.product : null
      return {
        variantId: String(v.id),
        productId: productObj ? String(productObj.id) : String(v.product),
        sku: v.sku,
        productName: productObj?.name ?? '',
        formatLabel: v.format_label,
        price: Money.of(v.price_xof),
        productStatus: productObj?.status ?? 'draft',
        variantStatus: v.status,
      }
    })
  }

  public async listProducts(query: ProductQuery, locale: Locale): Promise<ProductSummary[]> {
    const payload = await this.getPayloadInstance()
    const whereClauses: Array<Record<string, unknown>> = [{ status: { equals: 'active' } }]

    if (query.forWhom) {
      whereClauses.push({ for_whom: { contains: query.forWhom } })
    }
    if (query.need) {
      whereClauses.push({ needs: { contains: query.need } })
    }
    if (query.search?.trim()) {
      whereClauses.push({ name: { like: query.search.trim() } })
    }

    const productsRes = await payload.find({
      collection: 'products',
      locale,
      where: { and: whereClauses } as never,
      depth: 1,
      limit: 100,
      overrideAccess: true,
    })

    const productDocs = productsRes.docs as unknown as RawProductDoc[]
    if (productDocs.length === 0) return []

    const productIds = productDocs.map((p) => String(p.id))
    const variantsRes = await payload.find({
      collection: 'product_variants',
      locale,
      where: {
        and: [{ product: { in: productIds } }, { status: { equals: 'active' } }],
      },
      depth: 0,
      limit: 500,
      overrideAccess: true,
    })

    const variantDocs = variantsRes.docs as unknown as RawVariantDoc[]
    const availabilityMap = await this.inventory.getAvailability(
      variantDocs.map((v) => String(v.id)),
    )

    const variantsByProduct = new Map<string, RawVariantDoc[]>()
    for (const v of variantDocs) {
      const pid = typeof v.product === 'object' ? String(v.product.id) : String(v.product)
      const list = variantsByProduct.get(pid) ?? []
      list.push(v)
      variantsByProduct.set(pid, list)
    }

    const enriched = productDocs.map((p) => {
      const pid = String(p.id)
      const pVariants = (variantsByProduct.get(pid) ?? []).sort(
        (a, b) => (a.position ?? 0) - (b.position ?? 0),
      )
      const defaultVar = pVariants.find((v) => v.is_default) ?? pVariants[0] ?? null
      const minPriceXof =
        pVariants.length > 0 ? Math.min(...pVariants.map((v) => v.price_xof)) : null
      const statuses: AvailabilityBucket[] = pVariants.map(
        (v) => availabilityMap.get(String(v.id))?.status ?? 'out_of_stock',
      )
      const availabilityStatus = getBestAvailabilityBucket(statuses)
      const firstMedia =
        p.gallery && p.gallery[0] && typeof p.gallery[0] === 'object' ? p.gallery[0] : null

      return {
        id: pid,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline ?? '',
        isNew: Boolean(p.is_new),
        merchPosition: p.merch_position ?? 100,
        defaultVariantId: defaultVar ? String(defaultVar.id) : null,
        minPrice: minPriceXof !== null ? Money.of(minPriceXof) : null,
        primaryImageUrl: firstMedia?.url ?? null,
        primaryImageAlt: firstMedia?.alt ?? null,
        availabilityStatus,
        createdAt: p.createdAt,
      }
    })

    const filtered =
      query.includeOutOfStock === false
        ? enriched.filter((item) => item.availabilityStatus !== 'out_of_stock')
        : enriched

    return sortProductsByAvailability(filtered).map(
      ({ availabilityStatus: _status, createdAt: _createdAt, ...summary }) => summary,
    )
  }

  public async getProductBySlug(slug: string, locale: Locale): Promise<ProductDetail | null> {
    const payload = await this.getPayloadInstance()
    const res = await payload.find({
      collection: 'products',
      locale,
      where: { and: [{ slug: { equals: slug } }, { status: { equals: 'active' } }] },
      depth: 1,
      limit: 1,
      overrideAccess: true,
    })

    const p = res.docs[0] as unknown as RawProductDoc | undefined
    if (!p) return null

    const pid = String(p.id)
    const variantsRes = await payload.find({
      collection: 'product_variants',
      locale,
      where: { and: [{ product: { equals: pid } }, { status: { equals: 'active' } }] },
      depth: 0,
      limit: 50,
      overrideAccess: true,
    })

    const variants = (variantsRes.docs as unknown as RawVariantDoc[])
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((v) => ({
        id: String(v.id),
        sku: v.sku,
        formatLabel: v.format_label,
        packaging: v.packaging,
        netQuantity: v.net_quantity ?? null,
        unit: (v.unit ?? 'g') as 'g' | 'ml',
        price: Money.of(v.price_xof),
        compareAtPrice:
          v.compare_at_price_xof != null ? Money.of(v.compare_at_price_xof) : null,
        isDefault: Boolean(v.is_default),
      }))

    const defaultVar = variants.find((v) => v.isDefault) ?? variants[0] ?? null
    const minPrice =
      variants.length > 0
        ? Money.of(Math.min(...variants.map((v) => v.price.amountXof)))
        : null
    const firstMedia =
      p.gallery && p.gallery[0] && typeof p.gallery[0] === 'object' ? p.gallery[0] : null

    return {
      id: pid,
      slug: p.slug,
      name: p.name,
      tagline: p.tagline ?? '',
      shortDescription: p.short_description ?? '',
      description: p.description ?? '',
      forWhom: p.for_whom ?? [],
      needs: p.needs ?? [],
      benefits: (p.benefits ?? []).map((b) => b.text ?? '').filter(Boolean),
      usage: p.usage ?? '',
      precautions: p.precautions ?? '',
      storageAdvice: p.storage_advice ?? null,
      scent: p.scent ?? null,
      texture: p.texture ?? null,
      madeIn: p.made_in ?? 'Fait à la main à Dakar',
      compositionComplete: Boolean(p.composition_complete),
      isNew: Boolean(p.is_new),
      merchPosition: p.merch_position ?? 100,
      defaultVariantId: defaultVar?.id ?? null,
      minPrice,
      primaryImageUrl: firstMedia?.url ?? null,
      primaryImageAlt: firstMedia?.alt ?? null,
      variants,
    }
  }
}
