export type {
  OrderStatus,
  OrderChannel,
  OrderPayer,
  OrderPaymentMethod,
  PaymentTiming,
  OrderPaymentStatus,
  CancelReason,
  BuyerConfirmationMethod,
  RecipientConfirmationMethod,
  PreferredDeliverySlot,
  ShipmentStatus,
  ShipmentMethod,
  ShipmentFailureReason,
  ManualPaymentMethod,
  OrderItemRecord,
  OrderRecord,
  ShipmentRecord,
  ContactReputationRecord,
  PlaceOrderInput,
  PlaceOrderOutput,
} from './domain/order-types'
export {
  ALLOWED_ORDER_TRANSITIONS,
  validateOrderTransition,
  deriveOrderPaymentStatus,
  type OrderTransitionState,
  type OrderTransitionContext,
} from './domain/order-state-machine'
export {
  sha256Hex,
  hashIp,
  generateConfirmationCredentials,
  verifyHashConstantTime,
  computeOrderRequestFingerprint,
  buildWhatsAppConfirmationUrl,
  type ConfirmationCredentials,
} from './domain/order-security'
export type {
  NewOrderPersistenceData,
  AssignShipmentPersistenceInput,
  RecordManualPaymentPersistenceInput,
  OrderTimelineEvent,
  OrderRepository,
} from './ports/order-repository'
export { PlaceOrderService, type PlaceOrderShopConfig } from './application/place-order-service'
export {
  OrderConfirmationService,
  type ConfirmationPageView,
} from './application/confirmation-service'
export { OrderOperationsService } from './application/order-operations-service'
