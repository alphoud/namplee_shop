import type { Locale } from '@/modules/shared'

export const SYNTHETIC_EMAIL_DOMAIN = '@noemail.namplee.invalid'

export function isSyntheticEmail(email: string | null | undefined): boolean {
  if (!email) return false
  return email.toLowerCase().endsWith(SYNTHETIC_EMAIL_DOMAIN)
}

export function buildSyntheticEmail(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '')
  return `phone_${digits}${SYNTHETIC_EMAIL_DOMAIN}`
}

export function toPublicEmail(email: string | null | undefined): string | null {
  if (!email || isSyntheticEmail(email)) return null
  return email
}

export interface CustomerSession {
  readonly userId: string
  readonly name: string
  readonly phoneE164: string
  readonly email: string | null
  readonly sessionId: string
}

export interface CustomerProfile {
  readonly userId: string
  readonly preferredLocale: Locale
  readonly marketingEmailOptIn: boolean
  readonly marketingWhatsappOptIn: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly deletedAt: Date | null
  readonly anonymizedAt: Date | null
}

export interface CustomerAccountOverview {
  readonly user: {
    readonly id: string
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
  }
  readonly profile: CustomerProfile
}

export interface SavedRecipient {
  readonly id: string
  readonly userId: string
  readonly label: string
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly zoneId: string
  readonly commune: string
  readonly neighborhood: string
  readonly landmark: string
  readonly addressLine: string | null
  readonly instructions: string | null
  readonly isDefault: boolean
  readonly createdAt: Date
  readonly updatedAt: Date
}

export interface UpsertSavedRecipientInput {
  readonly id?: string
  readonly label: string
  readonly recipientName: string
  readonly recipientPhone: string
  readonly zoneId: string
  readonly commune: string
  readonly neighborhood: string
  readonly landmark: string
  readonly addressLine?: string | null
  readonly instructions?: string | null
  readonly isDefault?: boolean
}

export interface CustomerOrderLine {
  readonly variantId: string
  readonly sku: string
  readonly productName: string
  readonly formatLabel: string
  readonly unitPriceXof: number
  readonly quantity: number
  readonly lineTotalXof: number
}

export interface CustomerOrderSummary {
  readonly id: string
  readonly orderNumber: string
  readonly status: string
  readonly paymentStatus: string
  readonly isForSomeoneElse: boolean
  readonly recipientName: string
  readonly deliveryCommune: string
  readonly deliveryZoneName: string
  readonly totalXof: number
  readonly itemCount: number
  readonly placedAt: Date
}

export interface CustomerOrderDetail extends CustomerOrderSummary {
  readonly buyerName: string
  readonly buyerPhoneE164: string
  readonly buyerEmail: string | null
  readonly recipientPhoneE164: string
  readonly deliveryNeighborhood: string
  readonly deliveryLandmark: string
  readonly deliveryAddressLine: string | null
  readonly deliveryInstructions: string | null
  readonly giftMessage: string | null
  readonly hidePricesOnSlip: boolean
  readonly isSurprise: boolean
  readonly payer: string
  readonly paymentMethod: string
  readonly paymentTiming: string
  readonly subtotalXof: number
  readonly discountXof: number
  readonly shippingFeeXof: number
  readonly confirmedAt: Date | null
  readonly dispatchedAt: Date | null
  readonly deliveredAt: Date | null
  readonly cancelledAt: Date | null
  readonly items: ReadonlyArray<CustomerOrderLine>
}

export interface ReorderSkippedLine {
  readonly variantId: string
  readonly productName: string
  readonly formatLabel: string
  readonly reason: 'unavailable' | 'out_of_stock'
}

export interface CustomerDataExport {
  readonly exportedAt: string
  readonly user: {
    readonly id: string
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
  }
  readonly profile: CustomerProfile | null
  readonly savedRecipients: ReadonlyArray<SavedRecipient>
  readonly orders: ReadonlyArray<CustomerOrderDetail>
  readonly consents: ReadonlyArray<{
    readonly id: string
    readonly purpose: string
    readonly granted: boolean
    readonly documentVersion: string | null
    readonly source: string
    readonly createdAt: Date
  }>
}
