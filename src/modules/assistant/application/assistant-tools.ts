import type { CartService } from '@/modules/cart'
import type { ShippingConfigReader } from '@/modules/fulfillment'
import type { InventoryRepository } from '@/modules/inventory'
import type { OrderRepository } from '@/modules/orders'
import {
  Money,
  type IdGenerator,
  type Locale,
  type RateLimiter,
} from '@/modules/shared'
import type { TurnTokenRegistry } from '../domain/assistant-types'
import { normalizeForMatching } from '../domain/guardrails'
import type {
  AssistantCatalogProduct,
  AssistantKnowledgeReader,
  AssistantPolicyTopic,
  AssistantRuntimeConfig,
} from '../ports/assistant-knowledge-reader'
import type { AssistantToolCall, AssistantToolDefinition } from '../ports/assistant-llm-port'

export const ASSISTANT_TOOL_DEFINITIONS: ReadonlyArray<AssistantToolDefinition> = [
  {
    name: 'search_products',
    description:
      'Recherche les produits actifs du catalogue Namp’lee (max 5). Retourne uniquement des identifiants et des jetons {{price:...}}, jamais de montants bruts.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 100 },
        need: { type: 'string', maxLength: 50 },
        include_out_of_stock: { type: 'boolean' },
      },
    },
  },
  {
    name: 'get_product_details',
    description:
      'Retourne les détails d’un produit (ingrédients avec noms locaux, jetons de bienfaits, utilisation, précautions).',
    parameters: {
      type: 'object',
      properties: {
        product_id: { type: 'string' },
      },
      required: ['product_id'],
    },
  },
  {
    name: 'get_delivery_info',
    description:
      'Vérifie si une commune est desservie (Dakar → Thiès uniquement) et retourne les jetons de frais, seuil gratuit et délai.',
    parameters: {
      type: 'object',
      properties: {
        commune: { type: 'string', maxLength: 100 },
      },
    },
  },
  {
    name: 'get_policy',
    description:
      'Retourne un jeton {{policy:...}} pour une politique de la boutique (delivery, payment, returns, hours, conservation, diaspora).',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          enum: ['delivery', 'payment', 'returns', 'hours', 'conservation', 'diaspora'],
        },
      },
      required: ['topic'],
    },
  },
  {
    name: 'propose_add_to_cart',
    description:
      'Prépare une proposition d’ajout au panier (sans écrire en base). La cliente devra cliquer pour confirmer.',
    parameters: {
      type: 'object',
      properties: {
        variant_id: { type: 'string' },
        quantity: { type: 'integer', minimum: 1, maximum: 10 },
      },
      required: ['variant_id', 'quantity'],
    },
  },
  {
    name: 'get_cart_summary',
    description: 'Retourne les jetons du panier actuel de la cliente ({{cart_lines}}, {{cart_subtotal}}, {{cart_total}}).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_order_status',
    description:
      'Consulte le statut d’une commande via le numéro de commande et les 4 derniers chiffres du téléphone (rate-limité).',
    parameters: {
      type: 'object',
      properties: {
        order_number: { type: 'string', maxLength: 40 },
        phone_last4: { type: 'string', maxLength: 4 },
      },
      required: ['order_number', 'phone_last4'],
    },
  },
  {
    name: 'handoff_to_human',
    description:
      'Fournit le jeton {{whatsapp_handoff}} pour orienter la cliente vers notre équipe humaine sur WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', maxLength: 200 },
      },
      required: ['reason'],
    },
  },
]

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_confirmation: 'en attente de confirmation (à valider sous 24 h)',
  confirmed: 'confirmée',
  preparing: "en préparation à l'atelier",
  ready_for_dispatch: 'prête à partir',
  out_for_delivery: 'en cours de livraison',
  delivered: 'livrée',
  delivery_failed: 'livraison à reprogrammer',
  cancelled: 'annulée',
  returned: "retournée à l'atelier",
}

function buildWhatsAppUrl(primaryPhoneE164: string, reason: string): string {
  const digits = primaryPhoneE164.replace(/\D/g, '')
  const text = `Bonjour Namp'lee, je souhaite être accompagné(e) : ${reason.slice(0, 120)}`
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export interface AssistantToolsContext {
  readonly sessionId: string
  readonly locale: Locale
  readonly customerUserId: string | null
  readonly cartTokenHash: string | null
  readonly config: AssistantRuntimeConfig
  readonly catalog: ReadonlyArray<AssistantCatalogProduct>
  readonly registry: TurnTokenRegistry
}

export class AssistantToolsRunner {
  constructor(
    private readonly knowledge: AssistantKnowledgeReader,
    private readonly inventory: InventoryRepository,
    private readonly shipping: ShippingConfigReader,
    private readonly cartService: CartService,
    private readonly orders: OrderRepository,
    private readonly rateLimiter: RateLimiter,
    private readonly ids: IdGenerator,
  ) {}

  public async execute(
    call: AssistantToolCall,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    switch (call.name) {
      case 'search_products':
        return this.searchProducts(call.arguments, ctx)
      case 'get_product_details':
        return this.getProductDetails(call.arguments, ctx)
      case 'get_delivery_info':
        return this.getDeliveryInfo(call.arguments, ctx)
      case 'get_policy':
        return this.getPolicy(call.arguments, ctx)
      case 'propose_add_to_cart':
        return this.proposeAddToCart(call.arguments, ctx)
      case 'get_cart_summary':
        return this.getCartSummary(ctx)
      case 'get_order_status':
        return this.getOrderStatus(call.arguments, ctx)
      case 'handoff_to_human':
        return this.handoffToHuman(call.arguments, ctx)
      default:
        return { error: 'UNKNOWN_TOOL' }
    }
  }

  private async searchProducts(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const queryRaw = typeof args.query === 'string' ? args.query.slice(0, 100).trim() : ''
    const needRaw = typeof args.need === 'string' ? args.need.slice(0, 50).trim() : ''
    const includeOutOfStock = args.include_out_of_stock !== false

    const normQuery = normalizeForMatching(queryRaw)
    const normNeed = normalizeForMatching(needRaw)

    const allVariantIds = ctx.catalog.flatMap((p) => p.variants.map((v) => v.variantId))
    const availabilityMap = await this.inventory.getAvailability(allVariantIds)

    const scored = ctx.catalog
      .map((product) => {
        const searchable = normalizeForMatching(
          [
            product.name,
            product.tagline,
            ...product.needs,
            ...product.forWhom,
            ...product.benefits,
            product.scent ?? '',
            ...product.ingredients.flatMap((ing) => [
              ing.commonName,
              ing.inciName,
              ...ing.localNames,
            ]),
          ].join(' '),
        )

        let score = 0
        if (normQuery) {
          const words = normQuery.split(/\s+/).filter((w) => w.length >= 2)
          for (const w of words) {
            if (searchable.includes(w)) score += 2
          }
          if (searchable.includes(normQuery)) score += 3
        } else {
          score = 1
        }
        if (normNeed && searchable.includes(normNeed)) {
          score += 3
        }

        const variantEntries = product.variants.map((v) => {
          const avail = availabilityMap.get(v.variantId)
          return {
            variant: v,
            availability: avail?.status ?? ('out_of_stock' as const),
          }
        })
        const bestStatus: 'in_stock' | 'low_stock' | 'out_of_stock' = variantEntries.some(
          (e) => e.availability === 'in_stock',
        )
          ? 'in_stock'
          : variantEntries.some((e) => e.availability === 'low_stock')
            ? 'low_stock'
            : 'out_of_stock'

        return { product, score, variantEntries, bestStatus }
      })
      .filter((entry) => (includeOutOfStock ? true : entry.bestStatus !== 'out_of_stock'))
      .sort((a, b) => {
        const rank = (s: 'in_stock' | 'low_stock' | 'out_of_stock') =>
          s === 'in_stock' ? 0 : s === 'low_stock' ? 1 : 2
        if (b.score !== a.score) return b.score - a.score
        return rank(a.bestStatus) - rank(b.bestStatus)
      })

    const matched = scored.filter((s) => s.score > 0)
    const top = (matched.length > 0 ? matched : scored).slice(0, 5)

    const items = top.map(({ product, variantEntries, bestStatus }) => {
      ctx.registry.allowedProductIds.add(product.productId)
      const defaultEntry =
        variantEntries.find((e) => e.variant.isDefault) ?? variantEntries[0]

      if (defaultEntry) {
        ctx.registry.productCards.set(product.productId, {
          productId: product.productId,
          slug: product.slug,
          name: product.name,
          tagline: product.tagline,
          formatLabel: defaultEntry.variant.formatLabel,
          priceFormatted: defaultEntry.variant.price.format(),
          availability: bestStatus,
          defaultVariantId: defaultEntry.variant.variantId,
        })
      }

      return {
        product_id: product.productId,
        name: product.name,
        tagline: product.tagline,
        variants: variantEntries.map(({ variant, availability }) => {
          const priceToken = `{{price:${variant.variantId}}}`
          const formatToken = `{{format:${variant.variantId}}}`
          ctx.registry.tokens.set(priceToken, variant.price.format())
          ctx.registry.tokens.set(formatToken, variant.formatLabel)
          return {
            variant_id: variant.variantId,
            format_token: formatToken,
            price_token: priceToken,
            availability,
          }
        }),
      }
    })

    return { products: items }
  }

  private async getProductDetails(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const productId = typeof args.product_id === 'string' ? args.product_id.trim() : ''
    const product = ctx.catalog.find((p) => p.productId === productId || p.slug === productId)
    if (!product) {
      return { found: false }
    }

    ctx.registry.allowedProductIds.add(product.productId)

    const benefitsToken = `{{benefits:${product.productId}}}`
    const ingredientsToken = `{{ingredients:${product.productId}}}`
    const usageToken = `{{usage:${product.productId}}}`
    const precautionsToken = `{{precautions:${product.productId}}}`

    const ingredientNames = product.ingredients.map((ing) =>
      ing.localNames.length > 0
        ? `${ing.commonName} (${ing.localNames.join(', ')})`
        : ing.commonName,
    )

    ctx.registry.tokens.set(
      benefitsToken,
      product.benefits.length > 0
        ? product.benefits.join(' ; ')
        : product.tagline || 'Soin hydratant artisanal.',
    )
    ctx.registry.tokens.set(
      ingredientsToken,
      ingredientNames.length > 0
        ? ingredientNames.join(', ')
        : 'Beurre de karité pur et huiles végétales.',
    )
    ctx.registry.tokens.set(
      usageToken,
      product.usage || 'Appliquer une noisette sur peau ou cheveux propres et masser doucement.',
    )
    ctx.registry.tokens.set(
      precautionsToken,
      product.precautions ||
        "Usage externe uniquement. Conserver à l'abri de la chaleur directe.",
    )

    const allVariantIds = product.variants.map((v) => v.variantId)
    const availMap = await this.inventory.getAvailability(allVariantIds)
    const defaultVar = product.variants.find((v) => v.isDefault) ?? product.variants[0]
    if (defaultVar) {
      const priceToken = `{{price:${defaultVar.variantId}}}`
      const formatToken = `{{format:${defaultVar.variantId}}}`
      ctx.registry.tokens.set(priceToken, defaultVar.price.format())
      ctx.registry.tokens.set(formatToken, defaultVar.formatLabel)
      ctx.registry.productCards.set(product.productId, {
        productId: product.productId,
        slug: product.slug,
        name: product.name,
        tagline: product.tagline,
        formatLabel: defaultVar.formatLabel,
        priceFormatted: defaultVar.price.format(),
        availability: availMap.get(defaultVar.variantId)?.status ?? 'out_of_stock',
        defaultVariantId: defaultVar.variantId,
      })
    }

    return {
      found: true,
      product_id: product.productId,
      name: product.name,
      for_whom: product.forWhom,
      scent: product.scent,
      texture: product.texture,
      ingredient_names: ingredientNames,
      tokens: {
        benefits: benefitsToken,
        ingredients: ingredientsToken,
        usage: usageToken,
        precautions: precautionsToken,
        ...(defaultVar ? { price: `{{price:${defaultVar.variantId}}}` } : {}),
      },
    }
  }

  private async getDeliveryInfo(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const communeRaw = typeof args.commune === 'string' ? args.commune.slice(0, 100).trim() : ''
    const zones = await this.shipping.listActiveZones()
    const normCommune = normalizeForMatching(communeRaw)

    let matchedZone = zones[0] ?? null
    if (normCommune) {
      const exactOrPartial = zones.find(
        (z) =>
          normalizeForMatching(z.name).includes(normCommune) ||
          normCommune.includes(normalizeForMatching(z.name)) ||
          z.communes.some((c) => {
            const nc = normalizeForMatching(c)
            return nc === normCommune || nc.includes(normCommune) || normCommune.includes(nc)
          }),
      )
      if (!exactOrPartial) {
        const waToken = '{{whatsapp_handoff}}'
        const waUrl = buildWhatsAppUrl(
          ctx.config.primaryWhatsappE164,
          `Demande de livraison pour ${communeRaw}`,
        )
        ctx.registry.tokens.set(waToken, 'notre équipe sur WhatsApp')
        ctx.registry.whatsappHandoffUrl = waUrl
        return {
          served: false,
          commune: communeRaw,
          handoff_token: waToken,
        }
      }
      matchedZone = exactOrPartial
    }

    if (!matchedZone || !matchedZone.fee) {
      return { served: false }
    }

    const feeToken = `{{delivery_fee:${matchedZone.code}}}`
    const thresholdToken = `{{free_threshold:${matchedZone.code}}}`
    const etaToken = `{{eta:${matchedZone.code}}}`

    ctx.registry.tokens.set(feeToken, matchedZone.fee.format())
    ctx.registry.tokens.set(
      thresholdToken,
      matchedZone.freeShippingThreshold
        ? matchedZone.freeShippingThreshold.format()
        : 'non applicable',
    )
    ctx.registry.tokens.set(
      etaToken,
      matchedZone.etaMinHours && matchedZone.etaMaxHours
        ? `${matchedZone.etaMinHours}–${matchedZone.etaMaxHours} h`
        : '24–48 h',
    )

    return {
      served: true,
      zone_id: matchedZone.id,
      zone_name: matchedZone.name,
      tokens: {
        fee: feeToken,
        threshold: thresholdToken,
        eta: etaToken,
      },
    }
  }

  private async getPolicy(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const rawTopic = typeof args.topic === 'string' ? args.topic : 'delivery'
    const allowedTopics: AssistantPolicyTopic[] = [
      'delivery',
      'payment',
      'returns',
      'hours',
      'conservation',
      'diaspora',
    ]
    const topic: AssistantPolicyTopic = allowedTopics.includes(rawTopic as AssistantPolicyTopic)
      ? (rawTopic as AssistantPolicyTopic)
      : 'delivery'

    const text = await this.knowledge.getPolicyText(topic, ctx.locale)
    const token = `{{policy:${topic}}}`
    ctx.registry.tokens.set(token, text)
    return { topic, token }
  }

  private async proposeAddToCart(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const variantId = typeof args.variant_id === 'string' ? args.variant_id.trim() : ''
    const rawQty = typeof args.quantity === 'number' ? Math.floor(args.quantity) : 1
    const quantity = Math.max(1, Math.min(ctx.config.maxQtyPerLine, rawQty))

    let matchedProduct: AssistantCatalogProduct | undefined
    let matchedVariant: AssistantCatalogProduct['variants'][number] | undefined
    for (const p of ctx.catalog) {
      const v = p.variants.find((item) => item.variantId === variantId)
      if (v) {
        matchedProduct = p
        matchedVariant = v
        break
      }
    }

    if (!matchedProduct || !matchedVariant) {
      return { valid: false, reason: 'VARIANT_NOT_FOUND' }
    }

    const availMap = await this.inventory.getAvailability([matchedVariant.variantId])
    const avail = availMap.get(matchedVariant.variantId)
    if (!avail || avail.available <= 0) {
      return { valid: false, reason: 'OUT_OF_STOCK' }
    }

    const effectiveQty = Math.min(quantity, avail.available)
    const proposalId = `prop_${this.ids.uuidv7().slice(-8)}`
    const lineTotal = Money.of(matchedVariant.price.amountXof * effectiveQty)
    const priceToken = `{{price:${matchedVariant.variantId}}}`
    const formatToken = `{{format:${matchedVariant.variantId}}}`
    ctx.registry.tokens.set(priceToken, matchedVariant.price.format())
    ctx.registry.tokens.set(formatToken, matchedVariant.formatLabel)
    ctx.registry.allowedProductIds.add(matchedProduct.productId)

    ctx.registry.proposals.set(proposalId, {
      proposalId,
      variantId: matchedVariant.variantId,
      productName: matchedProduct.name,
      formatLabel: matchedVariant.formatLabel,
      quantity: effectiveQty,
      unitPriceFormatted: matchedVariant.price.format(),
      lineTotalFormatted: lineTotal.format(),
    })

    return {
      proposal_id: proposalId,
      valid: true,
      product_name: matchedProduct.name,
      format_token: formatToken,
      price_token: priceToken,
    }
  }

  private async getCartSummary(ctx: AssistantToolsContext): Promise<Record<string, unknown>> {
    const res = await this.cartService.getCartView({
      tokenHash: ctx.cartTokenHash,
      customerUserId: ctx.customerUserId,
      settings: {
        maxQtyPerLine: ctx.config.maxQtyPerLine,
        maxItemsPerOrder: ctx.config.maxItemsPerOrder,
        vatRegistered: ctx.config.vatRegistered,
        vatRateBps: ctx.config.vatRateBps,
      },
    })

    if (!res.ok || !res.value.quote || res.value.quote.lines.length === 0) {
      ctx.registry.tokens.set('{{cart_lines}}', 'votre panier est actuellement vide')
      ctx.registry.tokens.set('{{cart_subtotal}}', Money.zero().format())
      ctx.registry.tokens.set('{{cart_shipping}}', 'calculée selon votre zone')
      ctx.registry.tokens.set('{{cart_total}}', Money.zero().format())
      return {
        empty: true,
        tokens: {
          lines: '{{cart_lines}}',
          subtotal: '{{cart_subtotal}}',
          shipping: '{{cart_shipping}}',
          total: '{{cart_total}}',
        },
      }
    }

    const quote = res.value.quote
    const linesText = quote.lines
      .map((l) => `${l.quantity} × ${l.productName} (${l.formatLabel})`)
      .join(', ')
    ctx.registry.tokens.set('{{cart_lines}}', linesText)
    ctx.registry.tokens.set('{{cart_subtotal}}', quote.subtotal.format())
    ctx.registry.tokens.set(
      '{{cart_shipping}}',
      quote.shippingFee ? quote.shippingFee.format() : 'calculée selon votre zone',
    )
    ctx.registry.tokens.set('{{cart_total}}', quote.total.format())

    return {
      empty: false,
      tokens: {
        lines: '{{cart_lines}}',
        subtotal: '{{cart_subtotal}}',
        shipping: '{{cart_shipping}}',
        total: '{{cart_total}}',
      },
    }
  }

  private async getOrderStatus(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const rate = await this.rateLimiter.consume(
      `assistant:order_status:${ctx.sessionId}`,
      3,
      15 * 60,
    )
    if (!rate.allowed) {
      return { found: false, reason: 'RATE_LIMITED' }
    }

    const orderNumber =
      typeof args.order_number === 'string' ? args.order_number.trim().toUpperCase() : ''
    const phoneLast4 =
      typeof args.phone_last4 === 'string' ? args.phone_last4.replace(/\D/g, '').slice(-4) : ''

    if (!orderNumber || phoneLast4.length !== 4) {
      return { found: false, reason: 'INVALID_INPUT' }
    }

    const order = await this.orders.findByOrderNumber(orderNumber)
    if (!order) {
      return { found: false }
    }

    const buyerMatch = order.buyerPhoneE164.replace(/\D/g, '').endsWith(phoneLast4)
    const recipientMatch = order.recipientPhoneE164.replace(/\D/g, '').endsWith(phoneLast4)
    if (!buyerMatch && !recipientMatch) {
      return { found: false }
    }

    const statusLabel = ORDER_STATUS_LABELS[order.status] ?? order.status
    const token = `{{order_status:${order.orderNumber}}}`
    ctx.registry.tokens.set(token, `statut « ${statusLabel} » (${Money.of(order.totalXof).format()})`)
    return {
      found: true,
      token,
    }
  }

  private async handoffToHuman(
    args: Record<string, unknown>,
    ctx: AssistantToolsContext,
  ): Promise<Record<string, unknown>> {
    const reason =
      typeof args.reason === 'string' && args.reason.trim()
        ? args.reason.trim().slice(0, 200)
        : 'Question boutique'
    const waUrl = buildWhatsAppUrl(ctx.config.primaryWhatsappE164, reason)
    ctx.registry.whatsappHandoffUrl = waUrl
    ctx.registry.tokens.set('{{whatsapp_handoff}}', 'notre équipe sur WhatsApp')
    return { token: '{{whatsapp_handoff}}' }
  }
}
