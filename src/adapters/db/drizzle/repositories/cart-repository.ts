import { and, eq } from 'drizzle-orm'
import { mergeCartLines } from '@/modules/accounts'
import type { CartItemSource, CartRepository, PersistedCart } from '@/modules/cart'
import type { Locale } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { cartItems, carts } from '../schema'

type CartRow = typeof carts.$inferSelect

export class DrizzleCartRepository implements CartRepository {
  constructor(private readonly db: CommerceDb) {}

  private async hydrateCart(cart: CartRow | undefined): Promise<PersistedCart | null> {
    if (!cart) return null

    const items = await this.db
      .select({
        variantId: cartItems.variantId,
        quantity: cartItems.quantity,
        addedVia: cartItems.addedVia,
      })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id))

    return {
      id: cart.id,
      tokenHash: cart.tokenHash,
      customerUserId: cart.customerUserId,
      locale: cart.locale as Locale,
      status: cart.status as PersistedCart['status'],
      expiresAt: cart.expiresAt,
      items: items.map((i) => ({
        variantId: i.variantId,
        quantity: i.quantity,
        addedVia: i.addedVia as CartItemSource,
      })),
    }
  }

  public async findActiveByTokenHash(tokenHash: string): Promise<PersistedCart | null> {
    const found = await this.db
      .select()
      .from(carts)
      .where(and(eq(carts.tokenHash, tokenHash), eq(carts.status, 'active')))
      .limit(1)

    return this.hydrateCart(found[0])
  }

  public async findActiveByCustomerUserId(customerUserId: string): Promise<PersistedCart | null> {
    const found = await this.db
      .select()
      .from(carts)
      .where(and(eq(carts.customerUserId, customerUserId), eq(carts.status, 'active')))
      .limit(1)

    return this.hydrateCart(found[0])
  }

  public async createAnonymousCart(input: {
    readonly id: string
    readonly tokenHash: string
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart> {
    const now = new Date()
    await this.db.insert(carts).values({
      id: input.id,
      tokenHash: input.tokenHash,
      locale: input.locale,
      status: 'active',
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
    })

    return {
      id: input.id,
      tokenHash: input.tokenHash,
      customerUserId: null,
      locale: input.locale,
      status: 'active',
      expiresAt: input.expiresAt,
      items: [],
    }
  }

  public async createCustomerCart(input: {
    readonly id: string
    readonly customerUserId: string
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart> {
    const now = new Date()
    await this.db.insert(carts).values({
      id: input.id,
      tokenHash: null,
      customerUserId: input.customerUserId,
      locale: input.locale,
      status: 'active',
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
    })

    return {
      id: input.id,
      tokenHash: null,
      customerUserId: input.customerUserId,
      locale: input.locale,
      status: 'active',
      expiresAt: input.expiresAt,
      items: [],
    }
  }

  /**
   * Fusion transactionnelle du panier invité dans le panier actif du compte client.
   * Respecte l'index unique partiel `carts_active_customer_uidx`.
   */
  public async mergeGuestCartIntoCustomerCart(input: {
    readonly guestTokenHash: string
    readonly customerUserId: string
    readonly newCartId: string
    readonly maxQtyPerLine: number
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart | null> {
    await this.db.transaction(async (tx) => {
      const now = new Date()
      const [guestCart] = await tx
        .select()
        .from(carts)
        .where(and(eq(carts.tokenHash, input.guestTokenHash), eq(carts.status, 'active')))
        .limit(1)

      if (!guestCart) return

      const guestItems = await tx
        .select({
          variantId: cartItems.variantId,
          quantity: cartItems.quantity,
          addedVia: cartItems.addedVia,
        })
        .from(cartItems)
        .where(eq(cartItems.cartId, guestCart.id))

      const [existingCustomerCart] = await tx
        .select()
        .from(carts)
        .where(and(eq(carts.customerUserId, input.customerUserId), eq(carts.status, 'active')))
        .limit(1)

      if (existingCustomerCart && existingCustomerCart.id === guestCart.id) {
        return
      }

      if (!existingCustomerCart) {
        // Rattache directement le panier invité au compte client (un seul panier actif)
        await tx
          .update(carts)
          .set({
            customerUserId: input.customerUserId,
            tokenHash: null,
            expiresAt: input.expiresAt,
            updatedAt: now,
          })
          .where(eq(carts.id, guestCart.id))
        return
      }

      // Les deux paniers existent : fusionner les lignes puis marquer le panier invité abandonné
      const customerItems = await tx
        .select({
          variantId: cartItems.variantId,
          quantity: cartItems.quantity,
          addedVia: cartItems.addedVia,
        })
        .from(cartItems)
        .where(eq(cartItems.cartId, existingCustomerCart.id))

      const merged = mergeCartLines(
        customerItems.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
          addedVia: i.addedVia as CartItemSource,
        })),
        guestItems.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
          addedVia: i.addedVia as CartItemSource,
        })),
        input.maxQtyPerLine,
      )

      for (const line of merged) {
        await tx
          .insert(cartItems)
          .values({
            cartId: existingCustomerCart.id,
            variantId: line.variantId,
            quantity: line.quantity,
            addedVia: line.addedVia,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [cartItems.cartId, cartItems.variantId],
            set: {
              quantity: line.quantity,
              addedVia: line.addedVia,
              updatedAt: now,
            },
          })
      }

      await tx
        .update(carts)
        .set({ status: 'abandoned', updatedAt: now })
        .where(eq(carts.id, guestCart.id))

      await tx
        .update(carts)
        .set({ expiresAt: input.expiresAt, updatedAt: now })
        .where(eq(carts.id, existingCustomerCart.id))
    })

    return this.findActiveByCustomerUserId(input.customerUserId)
  }

  public async upsertItem(input: {
    readonly cartId: string
    readonly variantId: string
    readonly quantity: number
    readonly addedVia: CartItemSource
  }): Promise<void> {
    const now = new Date()
    await this.db
      .insert(cartItems)
      .values({
        cartId: input.cartId,
        variantId: input.variantId,
        quantity: input.quantity,
        addedVia: input.addedVia,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.variantId],
        set: {
          quantity: input.quantity,
          addedVia: input.addedVia,
          updatedAt: now,
        },
      })

    await this.db.update(carts).set({ updatedAt: now }).where(eq(carts.id, input.cartId))
  }

  public async removeItem(cartId: string, variantId: string): Promise<void> {
    await this.db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)))
    await this.db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId))
  }

  public async clearCart(cartId: string): Promise<void> {
    await this.db.delete(cartItems).where(eq(cartItems.cartId, cartId))
    await this.db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId))
  }
}
