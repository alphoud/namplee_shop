import type { Locale, TransactionContext } from '@/modules/shared'
import type {
  CustomerDataExport,
  CustomerOrderDetail,
  CustomerOrderSummary,
  CustomerProfile,
  SavedRecipient,
} from '../domain/account-types'

export interface AccountRepository {
  ensureProfile(input: {
    readonly userId: string
    readonly preferredLocale: Locale
    readonly marketingEmailOptIn?: boolean
    readonly marketingWhatsappOptIn?: boolean
  }): Promise<CustomerProfile>

  findProfile(userId: string): Promise<CustomerProfile | null>

  updatePreferences(
    tx: TransactionContext,
    input: {
      readonly userId: string
      readonly preferredLocale: Locale
      readonly marketingEmailOptIn: boolean
      readonly marketingWhatsappOptIn: boolean
      readonly updatedAt: Date
    },
  ): Promise<CustomerProfile>

  recordConsent(
    tx: TransactionContext,
    input: {
      readonly id: string
      readonly userId: string
      readonly purpose: 'marketing_email' | 'marketing_whatsapp' | 'terms' | 'privacy'
      readonly granted: boolean
      readonly documentVersion?: string | null
      readonly ipHash?: string | null
      readonly createdAt: Date
    },
  ): Promise<void>

  /**
   * Rattache une commande invitée (customer_user_id IS NULL) au compte client
   * si et seulement si le numéro de commande et le téléphone acheteur correspondent.
   */
  linkGuestOrderToCustomer(input: {
    readonly userId: string
    readonly orderNumber: string
    readonly buyerPhoneE164: string
  }): Promise<boolean>

  listOrdersForCustomer(userId: string, limit?: number): Promise<ReadonlyArray<CustomerOrderSummary>>

  findOrderDetailForCustomer(
    userId: string,
    orderIdOrNumber: string,
  ): Promise<CustomerOrderDetail | null>

  listSavedRecipients(userId: string): Promise<ReadonlyArray<SavedRecipient>>

  findSavedRecipient(userId: string, recipientId: string): Promise<SavedRecipient | null>

  upsertSavedRecipient(
    tx: TransactionContext,
    input: {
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
      readonly now: Date
    },
  ): Promise<SavedRecipient>

  deleteSavedRecipient(userId: string, recipientId: string): Promise<boolean>

  exportCustomerData(input: {
    readonly userId: string
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
    readonly exportedAt: Date
  }): Promise<CustomerDataExport>

  /**
   * Anonymise toutes les PII du compte dans le schéma commerce tout en préservant
   * les lignes de commandes, montants XOF et documents commerciaux (obligation OHADA 10 ans).
   */
  anonymizeCustomerCommerceData(
    tx: TransactionContext,
    input: {
      readonly userId: string
      readonly anonymizedAt: Date
    },
  ): Promise<void>
}
