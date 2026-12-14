import type { Locale } from '@/modules/shared'
import type { CartItemSource, CartStatus } from '../domain/cart-types'

export interface PersistedCartItem {
  readonly variantId: string
  readonly quantity: number
  readonly addedVia: CartItemSource
}

export interface PersistedCart {
  readonly id: string
  readonly tokenHash: string | null
  readonly customerUserId: string | null
  readonly locale: Locale
  readonly status: CartStatus
  readonly expiresAt: Date
  readonly items: ReadonlyArray<PersistedCartItem>
}

export interface CartRepository {
  findActiveByTokenHash(tokenHash: string): Promise<PersistedCart | null>
  findActiveByCustomerUserId(customerUserId: string): Promise<PersistedCart | null>
  createAnonymousCart(input: {
    readonly id: string
    readonly tokenHash: string
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart>
  createCustomerCart(input: {
    readonly id: string
    readonly customerUserId: string
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart>
  mergeGuestCartIntoCustomerCart(input: {
    readonly guestTokenHash: string
    readonly customerUserId: string
    readonly newCartId: string
    readonly maxQtyPerLine: number
    readonly locale: Locale
    readonly expiresAt: Date
  }): Promise<PersistedCart | null>
  upsertItem(input: {
    readonly cartId: string
    readonly variantId: string
    readonly quantity: number
    readonly addedVia: CartItemSource
  }): Promise<void>
  removeItem(cartId: string, variantId: string): Promise<void>
  clearCart(cartId: string): Promise<void>
}
