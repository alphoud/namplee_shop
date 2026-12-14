import type { StorefrontProductCardItem } from '@/components/storefront/ProductCard'
import { getContainer } from '@/config/container'
import { sortProductsByAvailability, type AvailabilityBucket } from '@/modules/catalog'
import type { DeliveryZone } from '@/modules/fulfillment'
import { Money } from '@/modules/shared'

export interface StorefrontIngredientView {
  readonly id: string
  readonly inciName: string
  readonly commonName: string
  readonly localNames: string | null
  readonly role: string | null
  readonly origin: string | null
  readonly organicCertified: boolean
}

export interface StorefrontVariantView {
  readonly id: string
  readonly sku: string
  readonly formatLabel: string
  readonly packaging: string
  readonly netQuantity: number | null
  readonly unit: 'g' | 'ml'
  readonly priceXof: number
  readonly priceFormatted: string
  readonly compareAtFormatted: string | null
  readonly isDefault: boolean
  readonly availability: AvailabilityBucket
  readonly available: number
}

export interface StorefrontProductDetailView {
  readonly id: string
  readonly slug: string
  readonly status: 'draft' | 'active' | 'archived'
  readonly name: string
  readonly tagline: string
  readonly shortDescription: string
  readonly description: string
  readonly isNew: boolean
  readonly forWhom: string[]
  readonly needs: string[]
  readonly benefits: string[]
  readonly usage: string
  readonly precautions: string
  readonly storageAdvice: string | null
  readonly scent: string | null
  readonly texture: string | null
  readonly paoMonths: number | null
  readonly madeIn: string
  readonly compositionComplete: boolean
  readonly keyIngredients: StorefrontIngredientView[]
  readonly composition: StorefrontIngredientView[]
  readonly images: Array<{ readonly url: string; readonly alt: string }>
  readonly variants: StorefrontVariantView[]
}

export interface StorefrontBusinessProfile {
  readonly legalStatus: string
  readonly tradeName: string
  readonly legalName: string | null
  readonly responsiblePersonName: string
  readonly addressLine: string | null
  readonly city: string
  readonly country: string
  readonly phones: string[]
  readonly contactEmail: string | null
  readonly rccm: string | null
  readonly ninea: string | null
  readonly taxRegime: string
  readonly vatRegistered: boolean
  readonly cdpDeclarationRef: string | null
  readonly arpReference: string | null
  readonly hostingMention: string
  readonly effectiveFrom: string | null
}

export interface StorefrontLegalDoc {
  readonly type: string
  readonly version: string
  readonly content: string
  readonly publishedAt: string | null
}

interface RawPayloadProduct {
  id: string
  slug: string
  status: 'draft' | 'active' | 'archived'
  createdAt?: string
  name: string
  tagline?: string | null
  short_description?: string | null
  description?: string | null
  is_new?: boolean | null
  merch_position?: number | null
  for_whom?: string[] | null
  needs?: string[] | null
  benefits?: Array<{ text: string }> | null
  usage?: string | null
  precautions?: string | null
  storage_advice?: string | null
  scent?: string | null
  texture?: string | null
  pao_months?: number | null
  made_in?: string | null
  composition_complete?: boolean | null
  gallery?: Array<{ url?: string | null; alt?: string | null } | string | null> | null
  key_ingredients?: Array<Record<string, unknown> | string> | null
  composition?: Array<Record<string, unknown> | string> | null
}

interface RawPayloadVariant {
  id: string
  product: string | { id: string }
  sku: string
  format_label: string
  packaging?: string | null
  net_quantity?: number | null
  unit?: 'g' | 'ml' | null
  price_xof?: number | null
  compare_at_price_xof?: number | null
  is_default?: boolean | null
  status: 'active' | 'archived'
}

function mapIngredient(raw: Record<string, unknown> | string): StorefrontIngredientView | null {
  if (typeof raw === 'string') return null
  return {
    id: String(raw.id ?? ''),
    inciName: String(raw.inci_name ?? ''),
    commonName: String(raw.common_name ?? ''),
    localNames: typeof raw.local_names === 'string' && raw.local_names ? raw.local_names : null,
    role: typeof raw.role === 'string' && raw.role ? raw.role : null,
    origin: typeof raw.origin === 'string' && raw.origin ? raw.origin : null,
    organicCertified: Boolean(raw.organic_certified),
  }
}

function extractImages(raw: RawPayloadProduct): Array<{ readonly url: string; readonly alt: string }> {
  const result: Array<{ readonly url: string; readonly alt: string }> = []
  for (const item of raw.gallery ?? []) {
    if (item && typeof item === 'object' && item.url) {
      result.push({
        url: item.url,
        alt: item.alt || raw.name,
      })
    }
  }
  return result
}

export async function listStorefrontCatalog(filters?: {
  readonly forWhom?: string
  readonly need?: string
}): Promise<StorefrontProductCardItem[]> {
  const container = getContainer()
  const payload = await container.getPayloadClient()

  const productsRes = await payload.find({
    collection: 'products',
    locale: 'fr',
    where: { status: { equals: 'active' } },
    limit: 100,
    depth: 2,
    overrideAccess: true,
  })

  const rawProducts = (productsRes.docs as unknown as RawPayloadProduct[]).filter((p) => {
    if (filters?.forWhom && !(p.for_whom ?? []).includes(filters.forWhom)) return false
    if (filters?.need && !(p.needs ?? []).includes(filters.need)) return false
    return true
  })

  if (rawProducts.length === 0) return []

  const productIds = rawProducts.map((p) => p.id)
  const variantsRes = await payload.find({
    collection: 'product_variants',
    locale: 'fr',
    where: {
      and: [
        { product: { in: productIds } },
        { status: { equals: 'active' } },
      ],
    },
    limit: 200,
    overrideAccess: true,
  })
  const rawVariants = variantsRes.docs as unknown as RawPayloadVariant[]
  const variantIds = rawVariants.map((v) => v.id)
  const availabilityMap = await container.inventoryRepository.getAvailability(variantIds)

  const variantsByProduct = new Map<string, RawPayloadVariant[]>()
  for (const v of rawVariants) {
    const pid = typeof v.product === 'string' ? v.product : v.product?.id
    if (!pid) continue
    const list = variantsByProduct.get(pid) ?? []
    list.push(v)
    variantsByProduct.set(pid, list)
  }

  const enriched = rawProducts.map((p) => {
    const pVars = variantsByProduct.get(p.id) ?? []
    const defaultVar = pVars.find((v) => v.is_default) ?? pVars[0] ?? null

    let bestBucket: AvailabilityBucket = 'out_of_stock'
    let bestAvailable = 0
    for (const v of pVars) {
      const snap = availabilityMap.get(v.id)
      const avail = snap?.available ?? 0
      const bucket: AvailabilityBucket = snap?.status ?? 'out_of_stock'
      if (avail > bestAvailable) bestAvailable = avail
      if (bucket === 'in_stock') {
        bestBucket = 'in_stock'
      } else if (bucket === 'low_stock' && bestBucket === 'out_of_stock') {
        bestBucket = 'low_stock'
      }
    }

    const defaultSnap = defaultVar ? availabilityMap.get(defaultVar.id) : null
    const images = extractImages(p)
    const priceXof = defaultVar?.price_xof ?? null

    return {
      availabilityStatus: bestBucket,
      merchPosition: p.merch_position ?? 100,
      createdAt: p.createdAt ?? new Date(0),
      card: {
        id: p.id,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline ?? '',
        isNew: Boolean(p.is_new),
        defaultVariantId: defaultVar?.id ?? null,
        formatLabel: defaultVar?.format_label ?? null,
        priceFormatted: typeof priceXof === 'number' ? Money.of(priceXof).format() : null,
        packaging: defaultVar?.packaging ?? 'glass_jar',
        primaryImageUrl: images[0]?.url ?? null,
        primaryImageAlt: images[0]?.alt ?? p.name,
        availability: bestBucket,
        available: defaultSnap?.available ?? bestAvailable,
      } satisfies StorefrontProductCardItem,
    }
  })

  // BR-STK-02 : disponibles en premier, épuisés toujours en fin de liste
  return sortProductsByAvailability(enriched).map((e) => e.card)
}

export async function getStorefrontProductDetail(
  slug: string,
): Promise<StorefrontProductDetailView | null> {
  const container = getContainer()
  const payload = await container.getPayloadClient()

  const productsRes = await payload.find({
    collection: 'products',
    locale: 'fr',
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 2,
    overrideAccess: true,
  })
  const raw = productsRes.docs[0] as unknown as RawPayloadProduct | undefined
  if (!raw || raw.status === 'draft') return null

  const variantsRes = await payload.find({
    collection: 'product_variants',
    locale: 'fr',
    where: {
      and: [{ product: { equals: raw.id } }, { status: { equals: 'active' } }],
    },
    limit: 50,
    overrideAccess: true,
  })
  const rawVariants = variantsRes.docs as unknown as RawPayloadVariant[]
  const availMap = await container.inventoryRepository.getAvailability(rawVariants.map((v) => v.id))

  const variants: StorefrontVariantView[] = rawVariants
    .filter((v) => typeof v.price_xof === 'number' && v.price_xof > 0)
    .map((v) => {
      const snap = availMap.get(v.id)
      return {
        id: v.id,
        sku: v.sku,
        formatLabel: v.format_label,
        packaging: v.packaging ?? 'glass_jar',
        netQuantity: v.net_quantity ?? null,
        unit: v.unit ?? 'g',
        priceXof: v.price_xof!,
        priceFormatted: Money.of(v.price_xof!).format(),
        compareAtFormatted:
          typeof v.compare_at_price_xof === 'number' && v.compare_at_price_xof > v.price_xof!
            ? Money.of(v.compare_at_price_xof).format()
            : null,
        isDefault: Boolean(v.is_default),
        availability: snap?.status ?? 'out_of_stock',
        available: snap?.available ?? 0,
      }
    })

  return {
    id: raw.id,
    slug: raw.slug,
    status: raw.status,
    name: raw.name,
    tagline: raw.tagline ?? '',
    shortDescription: raw.short_description ?? '',
    description: raw.description ?? '',
    isNew: Boolean(raw.is_new),
    forWhom: raw.for_whom ?? [],
    needs: raw.needs ?? [],
    benefits: (raw.benefits ?? []).map((b) => b.text).filter(Boolean),
    usage: raw.usage ?? '',
    precautions: raw.precautions ?? '',
    storageAdvice: raw.storage_advice ?? null,
    scent: raw.scent ?? null,
    texture: raw.texture ?? null,
    paoMonths: raw.pao_months ?? null,
    madeIn: raw.made_in ?? 'Sénégal',
    compositionComplete: Boolean(raw.composition_complete),
    keyIngredients: (raw.key_ingredients ?? [])
      .map(mapIngredient)
      .filter((i): i is StorefrontIngredientView => i !== null),
    composition: (raw.composition ?? [])
      .map(mapIngredient)
      .filter((i): i is StorefrontIngredientView => i !== null),
    images: extractImages(raw),
    variants,
  }
}

export async function listActiveDeliveryZones(): Promise<DeliveryZone[]> {
  return getContainer().shippingConfigReader.listActiveZones()
}

export async function getBusinessProfileView(): Promise<StorefrontBusinessProfile> {
  const payload = await getContainer().getPayloadClient()
  const raw = (await payload.findGlobal({
    slug: 'business_profile',
    overrideAccess: true,
  })) as unknown as Record<string, unknown>

  const phones = Array.isArray(raw.phones)
    ? (raw.phones as Array<{ phone_e164?: string }>)
        .map((p) => p.phone_e164 ?? '')
        .filter(Boolean)
    : []

  return {
    legalStatus: String(raw.legal_status ?? 'individual_unregistered'),
    tradeName: String(raw.trade_name ?? "Namp'lee"),
    legalName: typeof raw.legal_name === 'string' && raw.legal_name ? raw.legal_name : null,
    responsiblePersonName: String(raw.responsible_person_name ?? 'À confirmer'),
    addressLine: typeof raw.address_line === 'string' && raw.address_line ? raw.address_line : null,
    city: String(raw.city ?? 'Dakar'),
    country: String(raw.country ?? 'SN'),
    phones,
    contactEmail:
      typeof raw.contact_email === 'string' && raw.contact_email ? raw.contact_email : null,
    rccm: typeof raw.rccm === 'string' && raw.rccm ? raw.rccm : null,
    ninea: typeof raw.ninea === 'string' && raw.ninea ? raw.ninea : null,
    taxRegime: String(raw.tax_regime ?? 'none'),
    vatRegistered: Boolean(raw.vat_registered),
    cdpDeclarationRef:
      typeof raw.cdp_declaration_ref === 'string' && raw.cdp_declaration_ref
        ? raw.cdp_declaration_ref
        : null,
    arpReference:
      typeof raw.arp_reference === 'string' && raw.arp_reference ? raw.arp_reference : null,
    hostingMention: String(
      raw.hosting_mention ?? 'Hébergement en cours de configuration (Union européenne).',
    ),
    effectiveFrom:
      typeof raw.effective_from === 'string' && raw.effective_from ? raw.effective_from : null,
  }
}

export async function getCurrentLegalDocument(
  type: 'cgv' | 'confidentialite' | 'mentions_legales' | 'livraison_retours',
): Promise<StorefrontLegalDoc | null> {
  const payload = await getContainer().getPayloadClient()
  const res = await payload.find({
    collection: 'legal_documents',
    locale: 'fr',
    where: {
      and: [{ type: { equals: type } }, { is_current: { equals: true } }],
    },
    limit: 1,
    overrideAccess: true,
  })
  const doc = res.docs[0] as unknown as Record<string, unknown> | undefined
  if (!doc) return null
  return {
    type: String(doc.type),
    version: String(doc.version),
    content: String(doc.content ?? ''),
    publishedAt: typeof doc.published_at === 'string' ? doc.published_at : null,
  }
}

export async function getCmsPage(slug: string): Promise<{
  readonly title: string
  readonly content: string
  readonly seoTitle?: string | null
  readonly seoDescription?: string | null
} | null> {
  const payload = await getContainer().getPayloadClient()
  const res = await payload.find({
    collection: 'pages',
    locale: 'fr',
    where: { slug: { equals: slug } },
    limit: 1,
    overrideAccess: true,
  })
  const doc = res.docs[0] as unknown as {
    title?: string
    content?: string
    seo?: { title?: string | null; description?: string | null }
  } | undefined
  if (!doc || !doc.title) return null
  return {
    title: doc.title,
    content: doc.content ?? '',
    seoTitle: doc.seo?.title ?? null,
    seoDescription: doc.seo?.description ?? null,
  }
}

export async function listActiveKbArticles(): Promise<
  Array<{ readonly key: string; readonly title: string; readonly body: string }>
> {
  const payload = await getContainer().getPayloadClient()
  const res = await payload.find({
    collection: 'kb_articles',
    locale: 'fr',
    where: { status: { equals: 'active' } },
    limit: 20,
    overrideAccess: true,
  })
  return (res.docs as unknown as Array<{ key?: string; title?: string; body?: string }>).map(
    (d) => ({
      key: String(d.key ?? ''),
      title: String(d.title ?? ''),
      body: String(d.body ?? ''),
    }),
  )
}
