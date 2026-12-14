export {
  SYNTHETIC_EMAIL_DOMAIN,
  isSyntheticEmail,
  buildSyntheticEmail,
  toPublicEmail,
  type CustomerSession,
  type CustomerProfile,
  type CustomerAccountOverview,
  type SavedRecipient,
  type UpsertSavedRecipientInput,
  type CustomerOrderLine,
  type CustomerOrderSummary,
  type CustomerOrderDetail,
  type ReorderSkippedLine,
  type CustomerDataExport,
} from './domain/account-types'
export {
  MIN_CUSTOMER_PASSWORD_LENGTH,
  MAX_CUSTOMER_PASSWORD_LENGTH,
  validateCustomerPassword,
} from './domain/password-policy'
export { mergeCartLines, type MergeableCartLine } from './domain/cart-merge'
export type {
  AuthMutationOutcome,
  AuthSignOutOutcome,
  CustomerAuthPort,
} from './ports/customer-auth-port'
export type { AccountRepository } from './ports/account-repository'
export {
  CustomerAccountService,
  type RegisterCustomerInput,
  type RegisterCustomerOutcome,
  type LoginCustomerInput,
  type ReorderOutcome,
} from './application/customer-account-service'
