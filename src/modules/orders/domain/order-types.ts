import type { Locale, Money } from '@/modules/shared'

export type OrderStatus =
  | 'pending_confirmation'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_dispatch'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'cancelled'
  | 'returned'

export type OrderChannel = 'web' | 'assistant' | 'whatsapp' | 'phone' | 'admin'
export type OrderPayer = 'buyer' | 'recipient'
export type OrderPaymentMethod =
  | 'cash_on_delivery'
  | 'mobile_money_manual'
  | 'bank_transfer_manual'
  | 'wave'
  | 'orange_money'
  | 'card_aggregator'
export type PaymentTiming = 'on_delivery' | 'before_dispatch'
export type OrderPaymentStatus =
  | 'unpaid'
  | 'pending_verification'
  | 'paid'
  | 'partially_refunded'
  | 'refunded'
  | 'voided'
export type CancelReason =
  | 'buyer_request'
  | 'unconfirmed_timeout'
  | 'unreachable'
  | 'out_of_stock'
  | 'fraud_suspected'
  | 'admin_other'
export type BuyerConfirmationMethod =
  | 'link'
  | 'whatsapp'
  | 'phone_call'
  | 'in_person'
  | 'admin_created'
export type RecipientConfirmationMethod = 'phone_call' | 'whatsapp' | 'same_as_buyer'
export type PreferredDeliverySlot = 'morning' | 'afternoon' | 'evening' | 'anytime'
export type ShipmentStatus =
  | 'pending_assignment'
  | 'assigned'
  | 'picked_up'
  | 'delivered'
  | 'failed'
  | 'cancelled'
export type ShipmentMethod = 'internal_courier' | 'external_provider' | 'pickup'
export type ShipmentFailureReason =
  | 'recipient_unreachable'
  | 'address_not_found'
  | 'refused'
  | 'recipient_absent'
  | 'rescheduled'
  | 'other'
export type ManualPaymentMethod =
  | 'cash'
  | 'wave_transfer'
  | 'orange_money_transfer'
  | 'bank_transfer'
  | 'other'

export interface OrderItemRecord {
  readonly id: string
  readonly orderId: string
  readonly variantId: string
  readonly sku: string
  readonly productName: string
  readonly formatLabel: string
  readonly unitPriceXof: number
  readonly quantity: number
  readonly lineTotalXof: number
}

export interface OrderRecord {
  readonly id: string
  readonly orderNumber: string
  readonly channel: OrderChannel
  readonly customerUserId: string | null
  readonly locale: Locale
  readonly status: OrderStatus
  readonly version: number
  readonly buyerName: string
  readonly buyerPhoneE164: string
  readonly buyerEmail: string | null
  readonly buyerCountryCode: string
  readonly buyerWhatsapp: boolean
  readonly isForSomeoneElse: boolean
  readonly isSurprise: boolean
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly recipientAltPhoneE164: string | null
  readonly deliveryZoneId: string
  readonly deliveryZoneName: string
  readonly deliveryCommune: string
  readonly deliveryNeighborhood: string
  readonly deliveryLandmark: string
  readonly deliveryAddressLine: string | null
  readonly deliveryLat: string | null
  readonly deliveryLng: string | null
  readonly deliveryInstructions: string | null
  readonly preferredDeliverySlot: PreferredDeliverySlot
  readonly giftMessage: string | null
  readonly hidePricesOnSlip: boolean
  readonly buyerConfirmedAt: Date | null
  readonly buyerConfirmationMethod: BuyerConfirmationMethod | null
  readonly recipientConfirmedAt: Date | null
  readonly recipientConfirmationMethod: RecipientConfirmationMethod | null
  readonly confirmationExpiresAt: Date
  readonly confirmationTokenHash: string | null
  readonly confirmationCodeHash: string | null
  readonly payer: OrderPayer
  readonly paymentMethod: OrderPaymentMethod
  readonly paymentTiming: PaymentTiming
  readonly paymentStatus: OrderPaymentStatus
  readonly subtotalXof: number
  readonly discountXof: number
  readonly shippingFeeXof: number
  readonly taxIncludedXof: number
  readonly totalXof: number
  readonly termsVersion: string
  readonly privacyVersion: string
  readonly acceptedTermsAt: Date
  readonly idempotencyKey: string
  readonly requestFingerprint: string
  readonly cancelReason: CancelReason | null
  readonly cancelNote: string | null
  readonly internalNotes: string | null
  readonly placedAt: Date
  readonly confirmedAt: Date | null
  readonly dispatchedAt: Date | null
  readonly deliveredAt: Date | null
  readonly cancelledAt: Date | null
  readonly items: ReadonlyArray<OrderItemRecord>
}

export interface ShipmentRecord {
  readonly id: string
  readonly orderId: string
  readonly attemptNo: number
  readonly method: ShipmentMethod
  readonly courierId: string | null
  readonly courierName: string | null
  readonly courierPhoneE164: string | null
  readonly providerCode: string | null
  readonly providerReference: string | null
  readonly providerTrackingUrl: string | null
  readonly status: ShipmentStatus
  readonly failureReason: ShipmentFailureReason | null
  readonly costXof: number | null
  readonly cashToCollectXof: number
  readonly cashCollectedXof: number | null
  readonly cashCollectedAt: Date | null
  readonly cashRemittedAt: Date | null
  readonly cashRemittedToAdminId: string | null
  readonly version: number
}

export interface ContactReputationRecord {
  readonly phoneE164: string
  readonly ordersCount: number
  readonly deliveredCount: number
  readonly unconfirmedExpiredCount: number
  readonly failedDeliveryCount: number
  readonly requirePrepayment: boolean
  readonly blocked: boolean
  readonly blockedReason: string | null
}

export interface PlaceOrderInput {
  readonly channel: OrderChannel
  readonly locale: Locale
  readonly cartId?: string | null
  readonly customerUserId?: string | null
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly quantity: number }>
  readonly buyerName: string
  readonly buyerPhone: string
  readonly buyerEmail?: string | null
  readonly buyerWhatsapp?: boolean
  readonly isForSomeoneElse: boolean
  readonly isSurprise?: boolean
  readonly recipientName?: string | null
  readonly recipientPhone?: string | null
  readonly recipientAltPhone?: string | null
  readonly deliveryZoneId: string
  readonly deliveryCommune: string
  readonly deliveryNeighborhood: string
  readonly deliveryLandmark: string
  readonly deliveryAddressLine?: string | null
  readonly deliveryLat?: number | null
  readonly deliveryLng?: number | null
  readonly deliveryInstructions?: string | null
  readonly preferredDeliverySlot?: PreferredDeliverySlot
  readonly giftMessage?: string | null
  readonly hidePricesOnSlip?: boolean
  readonly payer: OrderPayer
  readonly paymentMethod: OrderPaymentMethod
  readonly paymentTiming: PaymentTiming
  readonly expectedTotalXof: number
  readonly expectedQuoteHash: string
  readonly promoCode?: string | null
  readonly termsAccepted: boolean
  readonly termsVersion: string
  readonly privacyVersion: string
  readonly marketingEmailOptIn?: boolean
  readonly marketingWhatsappOptIn?: boolean
  readonly idempotencyKey: string
  readonly turnstileToken?: string
  readonly clientIp: string
  readonly createdByAdminId?: string | null
}

export interface PlaceOrderOutput {
  readonly order: OrderRecord
  readonly idempotentReplay: boolean
  readonly confirmationToken?: string
  readonly confirmationCode?: string
  readonly whatsappConfirmationUrl?: string
  readonly totalFormatted: string
  readonly total: Money
}
