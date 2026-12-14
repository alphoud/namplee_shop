import type { Payload } from 'payload'
import type {
  AssistantCatalogIngredient,
  AssistantCatalogProduct,
  AssistantKnowledgeReader,
  AssistantPolicyTopic,
  AssistantRuntimeConfig,
} from '@/modules/assistant'
import { Money, type Locale } from '@/modules/shared'

interface RawShopSettings {
  assistant_enabled?: boolean | null
  assistant_persona_name?: string | null
  ai_daily_token_budget?: number | null
  opening_hours?: string | null
  max_qty_per_line?: number | null
  max_items_per_order?: number | null
  whatsapp_numbers?: Array<{ e164?: string; primary?: boolean }> | null
}

interface RawBusinessProfile {
  vat_registered?: boolean | null
  vat_rate_bps?: number | null
}

interface RawIngredient {
  common_name?: string | null
  inci_name?: string | null
  local_names?: Array<{ name?: string | null }> | null
  organic_certified?: boolean | null
}

interface RawProduct {
  id: string
  slug: string
  name: string
  tagline?: string | null
  for_whom?: string[] | null
  needs?: string[] | null
  benefits?: Array<{ text?: string | null }> | null
  usage?: string | null
  precautions?: string | null
  storage_advice?: string | null
  scent?: string | null
  texture?: string | null
  composition?: Array<{ ingredient?: string | RawIngredient | null }> | null
}

interface RawVariant {
  id: string
  product: string | { id: string }
  sku: string
  format_label: string
  price_xof: number
  is_default?: boolean | null
  position?: number | null
  status: string
}

export class PayloadAssistantKnowledgeReader implements AssistantKnowledgeReader {
  constructor(private readonly getPayloadInstance: () => Promise<Payload>) {}

  public async getAssistantConfig(): Promise<AssistantRuntimeConfig> {
    const payload = await this.getPayloadInstance()
    const [shop, biz] = await Promise.all([
      payload.findGlobal({
        slug: 'shop_settings',
        overrideAccess: true,
      }) as Promise<RawShopSettings>,
      payload.findGlobal({
        slug: 'business_profile',
        overrideAccess: true,
      }) as Promise<RawBusinessProfile>,
    ])

    const primaryWa =
      shop.whatsapp_numbers?.find((w) => w.primary)?.e164 ??
      shop.whatsapp_numbers?.[0]?.e164 ??
      '+221760210000'

    return {
      enabled: Boolean(shop.assistant_enabled),
      personaName: shop.assistant_persona_name?.trim() || 'Arame',
      dailyTokenBudget: shop.ai_daily_token_budget ?? 500_000,
      primaryWhatsappE164: primaryWa,
      openingHours: shop.opening_hours?.trim() || 'Lundi–samedi, 8 h–20 h',
      maxQtyPerLine: shop.max_qty_per_line ?? 10,
      maxItemsPerOrder: shop.max_items_per_order ?? 20,
      vatRegistered: Boolean(biz.vat_registered),
      vatRateBps: biz.vat_rate_bps ?? 1800,
    }
  }

  public async listActiveCatalog(locale: Locale): Promise<ReadonlyArray<AssistantCatalogProduct>> {
    const payload = await this.getPayloadInstance()
    const productsRes = await payload.find({
      collection: 'products',
      locale,
      where: { status: { equals: 'active' } },
      depth: 2,
      limit: 100,
      overrideAccess: true,
    })

    const rawProducts = productsRes.docs as unknown as RawProduct[]
    if (rawProducts.length === 0) return []

    const productIds = rawProducts.map((p) => String(p.id))
    const variantsRes = await payload.find({
      collection: 'product_variants',
      locale,
      where: {
        and: [{ product: { in: productIds } }, { status: { equals: 'active' } }],
      },
      depth: 0,
      limit: 300,
      overrideAccess: true,
    })

    const rawVariants = variantsRes.docs as unknown as RawVariant[]
    const variantsByProduct = new Map<string, RawVariant[]>()
    for (const v of rawVariants) {
      const pid = typeof v.product === 'object' ? String(v.product.id) : String(v.product)
      const arr = variantsByProduct.get(pid) ?? []
      arr.push(v)
      variantsByProduct.set(pid, arr)
    }

    return rawProducts.map((p) => {
      const pid = String(p.id)
      const variants = (variantsByProduct.get(pid) ?? [])
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((v) => ({
          variantId: String(v.id),
          sku: v.sku,
          formatLabel: v.format_label,
          price: Money.of(v.price_xof),
          isDefault: Boolean(v.is_default),
        }))

      const ingredients: AssistantCatalogIngredient[] = (p.composition ?? [])
        .map((row) => (typeof row.ingredient === 'object' && row.ingredient ? row.ingredient : null))
        .filter((ing): ing is RawIngredient => Boolean(ing))
        .map((ing) => ({
          commonName: ing.common_name ?? '',
          inciName: ing.inci_name ?? '',
          localNames: (ing.local_names ?? [])
            .map((l) => l.name ?? '')
            .filter(Boolean),
          organicCertified: Boolean(ing.organic_certified),
        }))
        .filter((ing) => ing.commonName.length > 0)

      return {
        productId: pid,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline ?? '',
        forWhom: p.for_whom ?? [],
        needs: p.needs ?? [],
        benefits: (p.benefits ?? []).map((b) => b.text ?? '').filter(Boolean),
        usage: p.usage ?? '',
        precautions: p.precautions ?? '',
        storageAdvice: p.storage_advice ?? null,
        scent: p.scent ?? null,
        texture: p.texture ?? null,
        ingredients,
        variants,
      }
    })
  }

  public async getPolicyText(topic: AssistantPolicyTopic, _locale: Locale): Promise<string> {
    const config = await this.getAssistantConfig()
    switch (topic) {
      case 'delivery':
        return "Nous livrons exclusivement à Dakar et ses environs jusqu'à Thiès (pas d'expédition internationale). Chaque commande est confirmée avant le départ du livreur."
      case 'payment':
        return "Vous pouvez régler à la livraison (espèces, Wave ou Orange Money remis au livreur) ou avant départ par transfert Wave, Orange Money ou virement, notamment pour un cadeau à un proche."
      case 'returns':
        return "Les retours sont possibles sous 7 jours pour tout produit non ouvert et dans son état d'origine. Contactez notre équipe pour organiser la prise en charge."
      case 'hours':
        return `Notre atelier et notre service client sont ouverts : ${config.openingHours}.`
      case 'conservation':
        return "Nos chantillys sont à base de beurre de karité pur : conservez votre pot à l'abri de la chaleur directe. Par forte chaleur, la texture peut se ramollir naturellement sans perdre ses qualités."
      case 'diaspora':
        return "Depuis l'étranger, choisissez l'option « Pour un proche à Dakar ou Thiès » au moment de la commande : vous renseignez votre numéro international, les coordonnées sénégalaises (+221) de votre proche, un mot cadeau et pouvez masquer les prix sur le bon de livraison."
    }
  }
}
