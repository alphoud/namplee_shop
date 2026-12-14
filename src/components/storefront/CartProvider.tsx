'use client'

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'

export interface ClientCartLine {
  readonly variantId: string
  readonly sku: string
  readonly productName: string
  readonly formatLabel: string
  readonly quantity: number
  readonly unitPriceXof: number
  readonly lineTotalXof: number
  readonly unitPriceFormatted: string
  readonly lineTotalFormatted: string
}

export interface ClientCartState {
  readonly cartId: string | null
  readonly itemCount: number
  readonly lines: ReadonlyArray<ClientCartLine>
  readonly subtotalXof: number
  readonly subtotalFormatted: string
  readonly discountXof: number
  readonly discountFormatted: string | null
  readonly promoCode: string | null
  readonly shippingFeeXof: number | null
  readonly shippingFeeFormatted: string | null
  readonly totalXof: number
  readonly totalFormatted: string
  readonly quoteHash: string | null
  readonly freeShippingRemainingXof: number | null
}

interface CartContextValue {
  readonly cart: ClientCartState
  readonly isOpen: boolean
  readonly isLoading: boolean
  readonly error: string | null
  readonly openDrawer: () => void
  readonly closeDrawer: () => void
  readonly refreshCart: (
    zoneId?: string | null,
    promoCode?: string | null,
  ) => Promise<{ readonly ok: boolean; readonly errorMessage?: string }>
  readonly setItemQuantity: (
    variantId: string,
    quantity: number,
    options?: {
      readonly openDrawer?: boolean
      readonly zoneId?: string | null
      readonly addedVia?: 'ui' | 'assistant'
    },
  ) => Promise<boolean>
}

const EMPTY_CART: ClientCartState = {
  cartId: null,
  itemCount: 0,
  lines: [],
  subtotalXof: 0,
  subtotalFormatted: '0 F CFA',
  discountXof: 0,
  discountFormatted: null,
  promoCode: null,
  shippingFeeXof: null,
  shippingFeeFormatted: null,
  totalXof: 0,
  totalFormatted: '0 F CFA',
  quoteHash: null,
  freeShippingRemainingXof: 10000,
}

const CartContext = createContext<CartContextValue | null>(null)

function formatXofDisplay(amount: number): string {
  const formatted = new Intl.NumberFormat('fr-SN', { maximumFractionDigits: 0 })
    .format(amount)
    .replace(/\u202f|\u00a0/g, ' ')
  return `${formatted} F CFA`
}

function mapApiCartResponse(data: Record<string, unknown>): ClientCartState {
  const quote = (data.quote ?? null) as {
    lines?: Array<{
      variantId: string
      sku: string
      productName: string
      formatLabel: string
      quantity: number
      unitPrice: number
      lineTotal: number
    }>
    subtotal?: number
    discount?: number
    promoCode?: string | null
    shippingFee?: number | null
    remainingForFreeShipping?: number | null
    total?: number
    quoteHash?: string
  } | null

  const rawLines = quote?.lines ?? []
  const lines: ClientCartLine[] = rawLines.map((l) => ({
    variantId: l.variantId,
    sku: l.sku,
    productName: l.productName,
    formatLabel: l.formatLabel,
    quantity: l.quantity,
    unitPriceXof: l.unitPrice,
    lineTotalXof: l.lineTotal,
    unitPriceFormatted: formatXofDisplay(l.unitPrice),
    lineTotalFormatted: formatXofDisplay(l.lineTotal),
  }))

  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0)
  const subtotalXof = quote?.subtotal ?? 0
  const discountXof = typeof quote?.discount === 'number' ? quote.discount : 0
  const promoCode = typeof quote?.promoCode === 'string' ? quote.promoCode : null
  const shippingFeeXof = typeof quote?.shippingFee === 'number' ? quote.shippingFee : null
  const totalXof = quote?.total ?? subtotalXof
  const freeShippingRemainingXof =
    typeof quote?.remainingForFreeShipping === 'number'
      ? quote.remainingForFreeShipping
      : Math.max(0, 10000 - subtotalXof)

  return {
    cartId: typeof data.cartId === 'string' ? data.cartId : null,
    itemCount,
    lines,
    subtotalXof,
    subtotalFormatted: formatXofDisplay(subtotalXof),
    discountXof,
    discountFormatted: discountXof > 0 ? formatXofDisplay(discountXof) : null,
    promoCode,
    shippingFeeXof,
    shippingFeeFormatted: shippingFeeXof === null ? null : formatXofDisplay(shippingFeeXof),
    totalXof,
    totalFormatted: formatXofDisplay(totalXof),
    quoteHash: quote?.quoteHash ?? null,
    freeShippingRemainingXof,
  }
}

export function CartProvider({ children }: { readonly children: React.ReactNode }) {
  const [cart, setCart] = useState<ClientCartState>(EMPTY_CART)
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestSeqRef = React.useRef(0)
  const activeZoneIdRef = React.useRef<string | null>(null)
  const activePromoCodeRef = React.useRef<string | null>(null)

  const refreshCart = useCallback(
    async (
      zoneId?: string | null,
      promoCode?: string | null,
    ): Promise<{ readonly ok: boolean; readonly errorMessage?: string }> => {
      if (zoneId !== undefined) {
        activeZoneIdRef.current = zoneId
      }
      if (promoCode !== undefined) {
        activePromoCodeRef.current = promoCode
      }
      const effectiveZoneId = zoneId !== undefined ? zoneId : activeZoneIdRef.current
      const effectivePromo = promoCode !== undefined ? promoCode : activePromoCodeRef.current
      const seq = ++requestSeqRef.current
      try {
        const params = new URLSearchParams()
        if (effectiveZoneId) params.set('zoneId', effectiveZoneId)
        if (effectivePromo) params.set('promoCode', effectivePromo)
        const qs = params.toString() ? `?${params.toString()}` : ''
        const res = await fetch(`/api/cart${qs}`, { cache: 'no-store' })
        const json = (await res.json()) as Record<string, unknown>
        if (!res.ok) {
          const errObj = json.error as { message?: string } | undefined
          return { ok: false, errorMessage: errObj?.message ?? 'Code avantage invalide.' }
        }
        if (seq === requestSeqRef.current) {
          setCart(mapApiCartResponse(json))
        }
        return { ok: true }
      } catch {
        return { ok: false, errorMessage: 'Connexion interrompue.' }
      }
    },
    [],
  )

  useEffect(() => {
    if (requestSeqRef.current === 0) {
      void refreshCart()
    }
  }, [refreshCart])

  const setItemQuantity = useCallback(
    async (
      variantId: string,
      quantity: number,
      options?: {
        readonly openDrawer?: boolean
        readonly zoneId?: string | null
        readonly addedVia?: 'ui' | 'assistant'
      },
    ): Promise<boolean> => {
      setIsLoading(true)
      setError(null)
      try {
        const res = await fetch('/api/cart/items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            variantId,
            quantity,
            zoneId: options?.zoneId ?? undefined,
            addedVia: options?.addedVia ?? undefined,
          }),
        })
        const json = (await res.json()) as Record<string, unknown>
        if (!res.ok) {
          const errObj = json.error as { message?: string } | undefined
          setError(errObj?.message ?? 'Impossible de mettre à jour le panier.')
          return false
        }
        setCart(mapApiCartResponse(json))
        if (options?.openDrawer) {
          setIsOpen(true)
        }
        return true
      } catch {
        setError('Connexion interrompue. Veuillez réessayer.')
        return false
      } finally {
        setIsLoading(false)
      }
    },
    [],
  )

  return (
    <CartContext.Provider
      value={{
        cart,
        isOpen,
        isLoading,
        error,
        openDrawer: () => setIsOpen(true),
        closeDrawer: () => setIsOpen(false),
        refreshCart,
        setItemQuantity,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext)
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider')
  }
  return ctx
}
