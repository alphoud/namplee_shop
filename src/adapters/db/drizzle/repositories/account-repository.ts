import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type {
  AccountRepository,
  CustomerDataExport,
  CustomerOrderDetail,
  CustomerOrderLine,
  CustomerOrderSummary,
  CustomerProfile,
  SavedRecipient,
} from '@/modules/accounts'
import { isUuid, type Locale, type TransactionContext } from '@/modules/shared'
import type { CommerceDb } from '../client'
import {
  carts,
  consentRecords,
  customerProfiles,
  orderItems,
  orders,
  savedRecipients,
} from '../schema'
import { unwrapDrizzleTx, type DrizzleTx } from '../unit-of-work'

function toProfile(row: typeof customerProfiles.$inferSelect): CustomerProfile {
  return {
    userId: row.userId,
    preferredLocale: row.preferredLocale as Locale,
    marketingEmailOptIn: row.marketingEmailOptIn,
    marketingWhatsappOptIn: row.marketingWhatsappOptIn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
    anonymizedAt: row.anonymizedAt,
  }
}

function toSavedRecipient(row: typeof savedRecipients.$inferSelect): SavedRecipient {
  return {
    id: row.id,
    userId: row.userId,
    label: row.label,
    recipientName: row.recipientName,
    recipientPhoneE164: row.recipientPhoneE164,
    zoneId: row.zoneId,
    commune: row.commune,
    neighborhood: row.neighborhood,
    landmark: row.landmark,
    addressLine: row.addressLine,
    instructions: row.instructions,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export class DrizzleAccountRepository implements AccountRepository {
  constructor(private readonly db: CommerceDb) {}

  private executor(tx?: TransactionContext): CommerceDb | DrizzleTx {
    return tx ? unwrapDrizzleTx(tx) : this.db
  }

  public async ensureProfile(input: {
    readonly userId: string
    readonly preferredLocale: Locale
    readonly marketingEmailOptIn?: boolean
    readonly marketingWhatsappOptIn?: boolean
  }): Promise<CustomerProfile> {
    const existing = await this.findProfile(input.userId)
    if (existing) return existing

    const now = new Date()
    await this.db
      .insert(customerProfiles)
      .values({
        userId: input.userId,
        preferredLocale: input.preferredLocale,
        marketingEmailOptIn: Boolean(input.marketingEmailOptIn),
        marketingWhatsappOptIn: Boolean(input.marketingWhatsappOptIn),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()

    const reloaded = await this.findProfile(input.userId)
    if (!reloaded) {
      throw new Error(`Impossible de créer le profil client pour ${input.userId}`)
    }
    return reloaded
  }

  public async findProfile(userId: string): Promise<CustomerProfile | null> {
    const [row] = await this.db
      .select()
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, userId))
      .limit(1)
    return row ? toProfile(row) : null
  }

  public async updatePreferences(
    tx: TransactionContext,
    input: {
      readonly userId: string
      readonly preferredLocale: Locale
      readonly marketingEmailOptIn: boolean
      readonly marketingWhatsappOptIn: boolean
      readonly updatedAt: Date
    },
  ): Promise<CustomerProfile> {
    const exec = this.executor(tx)
    const [updated] = await exec
      .update(customerProfiles)
      .set({
        preferredLocale: input.preferredLocale,
        marketingEmailOptIn: input.marketingEmailOptIn,
        marketingWhatsappOptIn: input.marketingWhatsappOptIn,
        updatedAt: input.updatedAt,
      })
      .where(eq(customerProfiles.userId, input.userId))
      .returning()

    if (!updated) {
      const [inserted] = await exec
        .insert(customerProfiles)
        .values({
          userId: input.userId,
          preferredLocale: input.preferredLocale,
          marketingEmailOptIn: input.marketingEmailOptIn,
          marketingWhatsappOptIn: input.marketingWhatsappOptIn,
          createdAt: input.updatedAt,
          updatedAt: input.updatedAt,
        })
        .returning()
      return toProfile(inserted!)
    }

    return toProfile(updated)
  }

  public async recordConsent(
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
  ): Promise<void> {
    const exec = this.executor(tx)
    await exec.insert(consentRecords).values({
      id: input.id,
      subjectType: 'user',
      subjectRef: input.userId,
      purpose: input.purpose,
      granted: input.granted,
      documentVersion: input.documentVersion ?? null,
      source: 'account',
      ipHash: input.ipHash ?? null,
      createdAt: input.createdAt,
    })
  }

  public async linkGuestOrderToCustomer(input: {
    readonly userId: string
    readonly orderNumber: string
    readonly buyerPhoneE164: string
  }): Promise<boolean> {
    const updated = await this.db
      .update(orders)
      .set({
        customerUserId: input.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orders.orderNumber, input.orderNumber),
          eq(orders.buyerPhoneE164, input.buyerPhoneE164),
          isNull(orders.customerUserId),
        ),
      )
      .returning({ id: orders.id })

    return updated.length > 0
  }

  public async listOrdersForCustomer(
    userId: string,
    limit = 50,
  ): Promise<ReadonlyArray<CustomerOrderSummary>> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(eq(orders.customerUserId, userId))
      .orderBy(desc(orders.placedAt))
      .limit(limit)

    if (rows.length === 0) return []

    const orderIds = rows.map((r) => r.id)
    const items = await this.db
      .select({
        orderId: orderItems.orderId,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))

    const qtyByOrder = new Map<string, number>()
    for (const item of items) {
      qtyByOrder.set(item.orderId, (qtyByOrder.get(item.orderId) ?? 0) + item.quantity)
    }

    return rows.map((row) => ({
      id: row.id,
      orderNumber: row.orderNumber,
      status: row.status,
      paymentStatus: row.paymentStatus,
      isForSomeoneElse: row.isForSomeoneElse,
      recipientName: row.recipientName,
      deliveryCommune: row.deliveryCommune,
      deliveryZoneName: row.deliveryZoneName,
      totalXof: row.totalXof,
      itemCount: qtyByOrder.get(row.id) ?? 0,
      placedAt: row.placedAt,
    }))
  }

  public async findOrderDetailForCustomer(
    userId: string,
    orderIdOrNumber: string,
  ): Promise<CustomerOrderDetail | null> {
    const matcher = isUuid(orderIdOrNumber)
      ? or(eq(orders.id, orderIdOrNumber), eq(orders.orderNumber, orderIdOrNumber))
      : eq(orders.orderNumber, orderIdOrNumber)

    const [row] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.customerUserId, userId), matcher))
      .limit(1)

    if (!row) return null

    const items = await this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, row.id))

    const mappedItems: CustomerOrderLine[] = items.map((i) => ({
      variantId: i.variantId,
      sku: i.sku,
      productName: i.productName,
      formatLabel: i.formatLabel,
      unitPriceXof: i.unitPriceXof,
      quantity: i.quantity,
      lineTotalXof: i.lineTotalXof,
    }))

    return {
      id: row.id,
      orderNumber: row.orderNumber,
      status: row.status,
      paymentStatus: row.paymentStatus,
      isForSomeoneElse: row.isForSomeoneElse,
      recipientName: row.recipientName,
      deliveryCommune: row.deliveryCommune,
      deliveryZoneName: row.deliveryZoneName,
      totalXof: row.totalXof,
      itemCount: mappedItems.reduce((sum, i) => sum + i.quantity, 0),
      placedAt: row.placedAt,
      buyerName: row.buyerName,
      buyerPhoneE164: row.buyerPhoneE164,
      buyerEmail: row.buyerEmail,
      recipientPhoneE164: row.recipientPhoneE164,
      deliveryNeighborhood: row.deliveryNeighborhood,
      deliveryLandmark: row.deliveryLandmark,
      deliveryAddressLine: row.deliveryAddressLine,
      deliveryInstructions: row.deliveryInstructions,
      giftMessage: row.giftMessage,
      hidePricesOnSlip: row.hidePricesOnSlip,
      isSurprise: row.isSurprise,
      payer: row.payer,
      paymentMethod: row.paymentMethod,
      paymentTiming: row.paymentTiming,
      subtotalXof: row.subtotalXof,
      discountXof: row.discountXof,
      shippingFeeXof: row.shippingFeeXof,
      confirmedAt: row.confirmedAt,
      dispatchedAt: row.dispatchedAt,
      deliveredAt: row.deliveredAt,
      cancelledAt: row.cancelledAt,
      items: mappedItems,
    }
  }

  public async listSavedRecipients(userId: string): Promise<ReadonlyArray<SavedRecipient>> {
    const rows = await this.db
      .select()
      .from(savedRecipients)
      .where(eq(savedRecipients.userId, userId))
      .orderBy(desc(savedRecipients.isDefault), desc(savedRecipients.updatedAt))

    return rows.map(toSavedRecipient)
  }

  public async findSavedRecipient(
    userId: string,
    recipientId: string,
  ): Promise<SavedRecipient | null> {
    if (!isUuid(recipientId)) return null
    const [row] = await this.db
      .select()
      .from(savedRecipients)
      .where(and(eq(savedRecipients.id, recipientId), eq(savedRecipients.userId, userId)))
      .limit(1)

    return row ? toSavedRecipient(row) : null
  }

  public async upsertSavedRecipient(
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
  ): Promise<SavedRecipient> {
    const exec = this.executor(tx)

    if (input.isDefault) {
      await exec
        .update(savedRecipients)
        .set({ isDefault: false, updatedAt: input.now })
        .where(eq(savedRecipients.userId, input.userId))
    }

    const [saved] = await exec
      .insert(savedRecipients)
      .values({
        id: input.id,
        userId: input.userId,
        label: input.label,
        recipientName: input.recipientName,
        recipientPhoneE164: input.recipientPhoneE164,
        zoneId: input.zoneId,
        commune: input.commune,
        neighborhood: input.neighborhood,
        landmark: input.landmark,
        addressLine: input.addressLine,
        instructions: input.instructions,
        isDefault: input.isDefault,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: savedRecipients.id,
        set: {
          label: input.label,
          recipientName: input.recipientName,
          recipientPhoneE164: input.recipientPhoneE164,
          zoneId: input.zoneId,
          commune: input.commune,
          neighborhood: input.neighborhood,
          landmark: input.landmark,
          addressLine: input.addressLine,
          instructions: input.instructions,
          isDefault: input.isDefault,
          updatedAt: input.now,
        },
      })
      .returning()

    return toSavedRecipient(saved!)
  }

  public async deleteSavedRecipient(userId: string, recipientId: string): Promise<boolean> {
    if (!isUuid(recipientId)) return false
    const deleted = await this.db
      .delete(savedRecipients)
      .where(and(eq(savedRecipients.id, recipientId), eq(savedRecipients.userId, userId)))
      .returning({ id: savedRecipients.id })
    return deleted.length > 0
  }

  public async exportCustomerData(input: {
    readonly userId: string
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
    readonly exportedAt: Date
  }): Promise<CustomerDataExport> {
    const [profile, recipients, orderSummaries, consents] = await Promise.all([
      this.findProfile(input.userId),
      this.listSavedRecipients(input.userId),
      this.listOrdersForCustomer(input.userId, 200),
      this.db
        .select()
        .from(consentRecords)
        .where(
          and(
            eq(consentRecords.subjectType, 'user'),
            eq(consentRecords.subjectRef, input.userId),
          ),
        )
        .orderBy(desc(consentRecords.createdAt)),
    ])

    const detailedOrders: CustomerOrderDetail[] = []
    for (const summary of orderSummaries) {
      const detail = await this.findOrderDetailForCustomer(input.userId, summary.id)
      if (detail) detailedOrders.push(detail)
    }

    return {
      exportedAt: input.exportedAt.toISOString(),
      user: {
        id: input.userId,
        name: input.name,
        phoneE164: input.phoneE164,
        email: input.email,
      },
      profile,
      savedRecipients: recipients,
      orders: detailedOrders,
      consents: consents.map((c) => ({
        id: c.id,
        purpose: c.purpose,
        granted: c.granted,
        documentVersion: c.documentVersion,
        source: c.source,
        createdAt: c.createdAt,
      })),
    }
  }

  public async anonymizeCustomerCommerceData(
    tx: TransactionContext,
    input: {
      readonly userId: string
      readonly anonymizedAt: Date
    },
  ): Promise<void> {
    const exec = this.executor(tx)

    // Supprime le carnet de proches enregistrés
    await exec.delete(savedRecipients).where(eq(savedRecipients.userId, input.userId))

    // Marque les paniers actifs comme abandonnés et détache le compte
    await exec
      .update(carts)
      .set({
        status: 'abandoned',
        updatedAt: input.anonymizedAt,
      })
      .where(and(eq(carts.customerUserId, input.userId), eq(carts.status, 'active')))

    await exec
      .update(carts)
      .set({
        customerUserId: null,
        tokenHash: sql`'anon-' || ${carts.id}::text`,
        updatedAt: input.anonymizedAt,
      })
      .where(and(eq(carts.customerUserId, input.userId), isNull(carts.tokenHash)))

    await exec
      .update(carts)
      .set({
        customerUserId: null,
        updatedAt: input.anonymizedAt,
      })
      .where(eq(carts.customerUserId, input.userId))

    // Anonymise les PII sur les commandes tout en préservant les montants et documents OHADA (10 ans)
    await exec
      .update(orders)
      .set({
        customerUserId: null,
        buyerName: 'Client anonymisé',
        buyerPhoneE164: '+221000000000',
        buyerEmail: null,
        recipientName: 'Destinataire anonymisé',
        recipientPhoneE164: '+221000000000',
        recipientAltPhoneE164: null,
        deliveryNeighborhood: 'Anonymisé',
        deliveryLandmark: 'Anonymisé',
        deliveryAddressLine: null,
        deliveryInstructions: null,
        giftMessage: null,
        updatedAt: input.anonymizedAt,
      })
      .where(eq(orders.customerUserId, input.userId))

    // Marque le profil comme supprimé et anonymisé
    await exec
      .update(customerProfiles)
      .set({
        marketingEmailOptIn: false,
        marketingWhatsappOptIn: false,
        deletedAt: input.anonymizedAt,
        anonymizedAt: input.anonymizedAt,
        updatedAt: input.anonymizedAt,
      })
      .where(eq(customerProfiles.userId, input.userId))
  }
}
