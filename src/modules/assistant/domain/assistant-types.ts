export type AssistantLanguage = 'fr' | 'wo' | 'mixed'

export type AssistantIntent =
  | 'product_question'
  | 'recommendation'
  | 'add_to_cart'
  | 'cart_question'
  | 'delivery_question'
  | 'policy_question'
  | 'order_status'
  | 'smalltalk'
  | 'out_of_scope'
  | 'medical'
  | 'abuse'

export type ValidatorResultStatus = 'pass' | 'repaired' | 'fallback'

export const ASSISTANT_INTENTS: ReadonlyArray<AssistantIntent> = [
  'product_question',
  'recommendation',
  'add_to_cart',
  'cart_question',
  'delivery_question',
  'policy_question',
  'order_status',
  'smalltalk',
  'out_of_scope',
  'medical',
  'abuse',
]

export interface AssistantStructuredOutput {
  readonly language: AssistantLanguage
  readonly intent: AssistantIntent
  readonly message: string
  readonly proposal_ids: ReadonlyArray<string>
  readonly product_ids: ReadonlyArray<string>
}

export const ASSISTANT_OUTPUT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    language: {
      type: 'string',
      enum: ['fr', 'wo', 'mixed'],
    },
    intent: {
      type: 'string',
      enum: [...ASSISTANT_INTENTS],
    },
    message: {
      type: 'string',
      maxLength: 600,
    },
    proposal_ids: {
      type: 'array',
      items: { type: 'string' },
    },
    product_ids: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['language', 'intent', 'message', 'proposal_ids', 'product_ids'],
  additionalProperties: false,
} as const

export interface AssistantProductCard {
  readonly productId: string
  readonly slug: string
  readonly name: string
  readonly tagline: string
  readonly formatLabel: string
  readonly priceFormatted: string
  readonly availability: 'in_stock' | 'low_stock' | 'out_of_stock'
  readonly defaultVariantId: string | null
}

export interface AssistantCartProposal {
  readonly proposalId: string
  readonly variantId: string
  readonly productName: string
  readonly formatLabel: string
  readonly quantity: number
  readonly unitPriceFormatted: string
  readonly lineTotalFormatted: string
}

export interface TurnTokenRegistry {
  readonly tokens: Map<string, string>
  readonly allowedProductIds: Set<string>
  readonly productCards: Map<string, AssistantProductCard>
  readonly proposals: Map<string, AssistantCartProposal>
  whatsappHandoffUrl: string | null
}

export function createTurnTokenRegistry(): TurnTokenRegistry {
  return {
    tokens: new Map(),
    allowedProductIds: new Set(),
    productCards: new Map(),
    proposals: new Map(),
    whatsappHandoffUrl: null,
  }
}

export interface AssistantTurnResponse {
  readonly sessionId: string
  readonly language: AssistantLanguage
  readonly intent: AssistantIntent
  readonly message: string
  readonly productCards: ReadonlyArray<AssistantProductCard>
  readonly proposals: ReadonlyArray<AssistantCartProposal>
  readonly whatsappHandoffUrl: string | null
  readonly validatorResult: ValidatorResultStatus
  readonly disclosure: string
}
