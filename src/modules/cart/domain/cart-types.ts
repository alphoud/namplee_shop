export type CartStatus = 'active' | 'converted' | 'abandoned'
export type CartItemSource = 'ui' | 'assistant'

export interface CartLineInput {
  readonly variantId: string
  readonly quantity: number
}
