import type { IssuedCommercialDocument } from '@/modules/legal'
import type { DomainError, Result, TransactionContext } from '@/modules/shared'
import type {
  BuyerConfirmationMethod,
  CancelReason,
  ContactReputationRecord,
  ManualPaymentMethod,
  OrderPaymentStatus,
  OrderRecord,
  OrderStatus,
  RecipientConfirmationMethod,
  ShipmentFailureReason,
  ShipmentMethod,
  ShipmentRecord,
  ShipmentStatus,
} from '../domain/order-types'

export interface NewOrderPersistenceData {
  readonly order: Omit<OrderRecord, 'items' | 'version'> & {
    readonly pricingSnapshot: Record<string, unknown>
    readonly clientIpHash: string | null
    readonly riskFlags: string[]
  }
  readonly items: OrderRecord['items']
  readonly cartId: string | null
  readonly consents: ReadonlyArray<{
    readonly purpose: 'terms' | 'privacy' | 'marketing_email' | 'marketing_whatsapp'
    readonly granted: boolean
    readonly documentVersion: string | null
    readonly ipHash: string | null
  }>
  readonly outboxEventType: 'order.placed' | 'order.confirmed'
  readonly outboxPayload: Record<string, unknown>
  readonly actorType: 'admin' | 'customer' | 'system'
  readonly actorId: string | null
}

export interface AssignShipmentPersistenceInput {
  readonly orderId: string
  readonly method: ShipmentMethod
  readonly courierId?: string | null
  readonly courierName?: string | null
  readonly courierPhoneE164?: string | null
  readonly providerCode?: string | null
  readonly providerReference?: string | null
  readonly providerTrackingUrl?: string | null
  readonly costXof?: number | null
  readonly cashToCollectXof: number
  readonly adminId: string
}

export interface RecordManualPaymentPersistenceInput {
  readonly orderId: string
  readonly method: ManualPaymentMethod
  readonly amountXof: number
  readonly payerName?: string | null
  readonly payerPhoneE164?: string | null
  readonly manualReference?: string | null
  readonly proofMediaKey?: string | null
  readonly shipmentId?: string | null
  readonly idempotencyKey: string
  readonly adminId: string
}

export interface OrderTimelineEvent {
  readonly id: string
  readonly type: string
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly createdAt: Date
}

export interface OrderRepository {
  findByIdempotencyKey(idempotencyKey: string): Promise<OrderRecord | null>
  findById(orderId: string): Promise<OrderRecord | null>
  findByOrderNumber(orderNumber: string): Promise<OrderRecord | null>
  listOrders(filters?: { readonly status?: OrderStatus; readonly limit?: number }): Promise<OrderRecord[]>
  listOrderEvents(orderId: string): Promise<OrderTimelineEvent[]>
  getContactReputation(phoneE164: string): Promise<ContactReputationRecord | null>
  countPendingConfirmationByBuyerPhone(phoneE164: string): Promise<number>
  nextDocumentNumber(
    tx: TransactionContext,
    docType: 'order' | 'receipt' | 'invoice' | 'credit_note',
    prefix: string,
    year: number,
    padLength?: number,
  ): Promise<string>
  createOrderInTx(tx: TransactionContext, data: NewOrderPersistenceData): Promise<OrderRecord>

  /**
   * Confirmation atomique par lien (GET ne modifie rien ; POST verrouille et vérifie expiration).
   */
  confirmByBuyerLinkInTx(
    tx: TransactionContext,
    orderId: string,
    now: Date,
    isForSomeoneElse: boolean,
  ): Promise<Result<OrderRecord, DomainError>>

  confirmByAdminInTx(
    tx: TransactionContext,
    params: {
      readonly orderId: string
      readonly expectedVersion: number
      readonly target: 'buyer' | 'recipient'
      readonly buyerMethod?: BuyerConfirmationMethod
      readonly recipientMethod?: RecipientConfirmationMethod
      readonly adminId: string
      readonly now: Date
    },
  ): Promise<Result<OrderRecord, DomainError>>

  recordContactAttemptInTx(
    tx: TransactionContext,
    params: {
      readonly orderId: string
      readonly target: 'buyer' | 'recipient'
      readonly channel: 'call' | 'whatsapp'
      readonly outcome: 'reached' | 'no_answer' | 'wrong_number'
      readonly note?: string | null
      readonly adminId: string
    },
  ): Promise<void>

  /**
   * Sélectionne (FOR UPDATE SKIP LOCKED) et annule les commandes expirées non confirmées.
   */
  claimExpiredUnconfirmedOrdersInTx(
    tx: TransactionContext,
    now: Date,
    reputationThreshold: number,
    limit?: number,
  ): Promise<OrderRecord[]>

  updateStatusOptimisticInTx(
    tx: TransactionContext,
    params: {
      readonly orderId: string
      readonly expectedVersion: number
      readonly allowedFrom: ReadonlyArray<OrderStatus>
      readonly toStatus: OrderStatus
      readonly patch?: {
        readonly cancelReason?: CancelReason | null
        readonly cancelNote?: string | null
        readonly dispatchedAt?: Date | null
        readonly deliveredAt?: Date | null
        readonly cancelledAt?: Date | null
      }
      readonly actorType: 'admin' | 'customer' | 'system'
      readonly actorId: string | null
      readonly eventData?: Record<string, unknown>
      readonly outboxEvent?: {
        readonly eventType: string
        readonly payload: Record<string, unknown>
      }
    },
  ): Promise<Result<OrderRecord, DomainError>>

  getActiveShipment(orderId: string): Promise<ShipmentRecord | null>
  getActiveShipmentInTx(tx: TransactionContext, orderId: string): Promise<ShipmentRecord | null>
  assignShipmentInTx(
    tx: TransactionContext,
    input: AssignShipmentPersistenceInput,
  ): Promise<ShipmentRecord>
  updateShipmentStatusInTx(
    tx: TransactionContext,
    params: {
      readonly shipmentId: string
      readonly status: ShipmentStatus
      readonly failureReason?: ShipmentFailureReason | null
      readonly proofNote?: string | null
      readonly now: Date
    },
  ): Promise<ShipmentRecord>
  createRetryShipmentInTx(
    tx: TransactionContext,
    orderId: string,
    cashToCollectXof: number,
  ): Promise<ShipmentRecord>

  recordManualPaymentInTx(
    tx: TransactionContext,
    input: RecordManualPaymentPersistenceInput,
    orderTotalXof: number,
    now: Date,
  ): Promise<{ readonly paymentId: string; readonly derivedPaymentStatus: OrderPaymentStatus }>

  incrementReputationOutcomeInTx(
    tx: TransactionContext,
    phoneE164: string,
    outcome: 'delivered' | 'failed_delivery',
    reputationThreshold: number,
  ): Promise<void>

  remitCourierCashInTx(
    tx: TransactionContext,
    shipmentId: string,
    adminId: string,
    now: Date,
  ): Promise<Result<ShipmentRecord, DomainError>>

  listUnremittedCourierCash(): Promise<ShipmentRecord[]>
  listCommercialDocuments(orderId: string): Promise<IssuedCommercialDocument[]>
  findCommercialDocumentById(docId: string): Promise<IssuedCommercialDocument | null>
}
