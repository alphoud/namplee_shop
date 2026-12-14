import type { CatalogReader } from '@/modules/catalog'
import type { ShippingConfigReader } from '@/modules/fulfillment'
import type { InventoryRepository } from '@/modules/inventory'
import {
  normalizePromoCode,
  validatePromotionEligibility,
  type PromotionRepository,
} from '@/modules/promotions'
import {
  domainError,
  err,
  ok,
  type Clock,
  type DomainError,
  type IdGenerator,
  type Locale,
  type Result,
} from '@/modules/shared'
import { CartPricingService, type CartQuote, type PricingSettings } from '../domain/cart-pricing'
import type { CartItemSource } from '../domain/cart-types'
import type { CartRepository, PersistedCart } from '../ports/cart-repository'

export interface CartView {
  readonly cartId: string | null
  readonly quote: CartQuote | null
  readonly warnings: ReadonlyArray<{ readonly variantId: string; readonly message: string }>
}

const CART_TTL_MS = 30 * 24 * 60 * 60 * 1000

export class CartService {
  constructor(
    private readonly carts: CartRepository,
    private readonly catalog: CatalogReader,
    private readonly inventory: InventoryRepository,
    private readonly shipping: ShippingConfigReader,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly promotions?: PromotionRepository,
  ) {}

  public async getCartView(input: {
    readonly tokenHash: string | null
    readonly customerUserId?: string | null
    readonly zoneId?: string | null
    readonly promoCode?: string | null
    readonly settings: PricingSettings
  }): Promise<Result<CartView, DomainError>> {
    let cart: PersistedCart | null = null
    if (input.customerUserId) {
      cart = await this.carts.findActiveByCustomerUserId(input.customerUserId)
    }
    if (!cart && input.tokenHash) {
      cart = await this.carts.findActiveByTokenHash(input.tokenHash)
    }
    if (!cart || cart.items.length === 0) {
      return ok({ cartId: cart?.id ?? null, quote: null, warnings: [] })
    }

    return this.buildCartView(
      cart,
      input.zoneId ?? null,
      input.settings,
      input.promoCode ?? null,
    )
  }

  /**
   * Ajoute ou met à jour un article dans le panier (client connecté ou invité).
   * §8.6 : N'effectue AUCUNE réservation de stock (vérifie uniquement la disponibilité indicative).
   */
  public async setItemQuantity(input: {
    readonly tokenHash: string | null
    readonly customerUserId?: string | null
    readonly locale: Locale
    readonly variantId: string
    readonly quantity: number
    readonly addedVia: CartItemSource
    readonly zoneId?: string | null
    readonly settings: PricingSettings
  }): Promise<Result<CartView, DomainError>> {
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 0) {
      return err(domainError('VALIDATION_ERROR', 'Quantité invalide.'))
    }
    if (input.quantity > input.settings.maxQtyPerLine) {
      return err(
        domainError(
          'VALIDATION_ERROR',
          `Maximum ${input.settings.maxQtyPerLine} unités autorisées par article.`,
        ),
      )
    }

    let cart = input.customerUserId
      ? await this.carts.findActiveByCustomerUserId(input.customerUserId)
      : input.tokenHash
        ? await this.carts.findActiveByTokenHash(input.tokenHash)
        : null

    if (!cart) {
      if (input.quantity === 0) {
        return ok({ cartId: null, quote: null, warnings: [] })
      }
      const expiresAt = new Date(this.clock.now().getTime() + CART_TTL_MS)
      if (input.customerUserId) {
        cart = await this.carts.createCustomerCart({
          id: this.ids.uuidv7(),
          customerUserId: input.customerUserId,
          locale: input.locale,
          expiresAt,
        })
      } else if (input.tokenHash) {
        cart = await this.carts.createAnonymousCart({
          id: this.ids.uuidv7(),
          tokenHash: input.tokenHash,
          locale: input.locale,
          expiresAt,
        })
      } else {
        return err(domainError('VALIDATION_ERROR', 'Identifiant de panier manquant.'))
      }
    }

    if (input.quantity === 0) {
      await this.carts.removeItem(cart.id, input.variantId)
    } else {
      const variants = await this.catalog.getSellableVariants([input.variantId])
      const variant = variants[0]
      if (!variant || variant.productStatus !== 'active' || variant.variantStatus !== 'active') {
        return err(
          domainError('PRODUCT_UNAVAILABLE', "Cet article n'est pas disponible à la vente.", {
            variantId: input.variantId,
          }),
        )
      }

      const otherQty = cart.items
        .filter((i) => i.variantId !== input.variantId)
        .reduce((sum, i) => sum + i.quantity, 0)
      if (otherQty + input.quantity > input.settings.maxItemsPerOrder) {
        return err(
          domainError(
            'VALIDATION_ERROR',
            `Maximum ${input.settings.maxItemsPerOrder} articles autorisés par commande.`,
          ),
        )
      }

      await this.carts.upsertItem({
        cartId: cart.id,
        variantId: input.variantId,
        quantity: input.quantity,
        addedVia: input.addedVia,
      })
    }

    const refreshed = input.customerUserId
      ? await this.carts.findActiveByCustomerUserId(input.customerUserId)
      : input.tokenHash
        ? await this.carts.findActiveByTokenHash(input.tokenHash)
        : null

    if (!refreshed || refreshed.items.length === 0) {
      return ok({ cartId: refreshed?.id ?? cart.id, quote: null, warnings: [] })
    }

    return this.buildCartView(refreshed, input.zoneId ?? null, input.settings)
  }

  public async mergeGuestCart(input: {
    readonly guestTokenHash: string | null
    readonly customerUserId: string
    readonly locale: Locale
    readonly maxQtyPerLine: number
  }): Promise<PersistedCart | null> {
    if (!input.guestTokenHash) {
      return this.carts.findActiveByCustomerUserId(input.customerUserId)
    }

    return this.carts.mergeGuestCartIntoCustomerCart({
      guestTokenHash: input.guestTokenHash,
      customerUserId: input.customerUserId,
      newCartId: this.ids.uuidv7(),
      maxQtyPerLine: input.maxQtyPerLine,
      locale: input.locale,
      expiresAt: new Date(this.clock.now().getTime() + CART_TTL_MS),
    })
  }

  private async buildCartView(
    cart: PersistedCart,
    zoneId: string | null,
    settings: PricingSettings,
    promoCode: string | null = null,
  ): Promise<Result<CartView, DomainError>> {
    const variantIds = cart.items.map((i) => i.variantId)
    const [variants, availabilityMap, zone] = await Promise.all([
      this.catalog.getSellableVariants(variantIds),
      this.inventory.getAvailability(variantIds),
      zoneId ? this.shipping.getZone(zoneId) : Promise.resolve(null),
    ])

    const variantsById = new Map(variants.map((v) => [v.variantId, v]))

    let appliedPromo = null
    if (promoCode && promoCode.trim().length > 0 && this.promotions) {
      const normalizedCode = normalizePromoCode(promoCode)
      const promoRecord = await this.promotions.findByCode(normalizedCode)
      if (!promoRecord) {
        return err(domainError('NOT_FOUND', 'Code avantage introuvable.'))
      }
      const prelimSubtotal = cart.items.reduce((sum, item) => {
        const v = variantsById.get(item.variantId)
        return sum + (v ? v.price.amountXof * item.quantity : 0)
      }, 0)
      const check = validatePromotionEligibility(promoRecord, {
        now: this.clock.now(),
        subtotalXof: prelimSubtotal,
        customerRedemptionsCount: 0,
      })
      if (!check.ok) return check
      appliedPromo = check.value
    }

    const quoteRes = CartPricingService.quote({
      requestedLines: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      variantsById,
      zone,
      settings,
      promotion: appliedPromo,
    })

    if (!quoteRes.ok) {
      return quoteRes
    }

    const warnings: Array<{ variantId: string; message: string }> = []
    for (const item of cart.items) {
      const avail = availabilityMap.get(item.variantId)
      const available = avail?.available ?? 0
      if (available <= 0) {
        warnings.push({
          variantId: item.variantId,
          message: 'Cet article est actuellement épuisé.',
        })
      } else if (item.quantity > available) {
        warnings.push({
          variantId: item.variantId,
          message: `Plus que ${available} disponible(s) pour cet article.`,
        })
      }
    }

    return ok({
      cartId: cart.id,
      quote: quoteRes.value,
      warnings,
    })
  }
}
