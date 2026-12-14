import type { Locale, Money } from '@/modules/shared'

export type AssistantPolicyTopic =
  | 'delivery'
  | 'payment'
  | 'returns'
  | 'hours'
  | 'conservation'
  | 'diaspora'

export interface AssistantRuntimeConfig {
  readonly enabled: boolean
  readonly personaName: string
  readonly dailyTokenBudget: number
  readonly primaryWhatsappE164: string
  readonly openingHours: string
  readonly maxQtyPerLine: number
  readonly maxItemsPerOrder: number
  readonly vatRegistered: boolean
  readonly vatRateBps: number
}

export interface AssistantCatalogIngredient {
  readonly commonName: string
  readonly inciName: string
  readonly localNames: ReadonlyArray<string>
  readonly organicCertified: boolean
}

export interface AssistantCatalogVariant {
  readonly variantId: string
  readonly sku: string
  readonly formatLabel: string
  readonly price: Money
  readonly isDefault: boolean
}

export interface AssistantCatalogProduct {
  readonly productId: string
  readonly slug: string
  readonly name: string
  readonly tagline: string
  readonly forWhom: ReadonlyArray<string>
  readonly needs: ReadonlyArray<string>
  readonly benefits: ReadonlyArray<string>
  readonly usage: string
  readonly precautions: string
  readonly storageAdvice: string | null
  readonly scent: string | null
  readonly texture: string | null
  readonly ingredients: ReadonlyArray<AssistantCatalogIngredient>
  readonly variants: ReadonlyArray<AssistantCatalogVariant>
}

export interface AssistantKnowledgeReader {
  getAssistantConfig(): Promise<AssistantRuntimeConfig>
  listActiveCatalog(locale: Locale): Promise<ReadonlyArray<AssistantCatalogProduct>>
  getPolicyText(topic: AssistantPolicyTopic, locale: Locale): Promise<string>
}
