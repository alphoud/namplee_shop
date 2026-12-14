import type { InventoryRepository } from '@/modules/inventory'
import {
  domainError,
  err,
  Money,
  ok,
  type Clock,
  type DomainError,
  type Result,
  type UnitOfWork,
} from '@/modules/shared'
import { verifyHashConstantTime } from '../domain/order-security'
import type {
  BuyerConfirmationMethod,
  OrderRecord,
  RecipientConfirmationMethod,
} from '../domain/order-types'
import type { OrderRepository } from '../ports/order-repository'

export interface ConfirmationPageView {
  readonly orderNumber: string
  readonly status: OrderRecord['status']
  readonly buyerFirstName: string
  readonly recipientFirstName: string
  readonly isForSomeoneElse: boolean
  readonly deliveryCommune: string
  readonly totalFormatted: string
  readonly confirmationExpiresAt: Date
  readonly alreadyConfirmed: boolean
  readonly items: ReadonlyArray<{
    readonly productName: string
    readonly formatLabel: string
    readonly quantity: number
    readonly lineTotalFormatted: string
  }>
}

export class OrderConfirmationService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryRepository,
    private readonly clock: Clock,
  ) {}

  /**
   * Lecture seule pour GET /c/[orderNumber]?t=... (§9.2, T-CNF-01).
   * NE DOIT JAMAIS confirmer la commande.
   */
  public async inspectConfirmationLink(
    orderNumber: string,
    rawToken: string,
  ): Promise<Result<ConfirmationPageView, DomainError>> {
    const order = await this.orders.findByOrderNumber(orderNumber)
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    if (order.status === 'cancelled' && order.cancelReason === 'unconfirmed_timeout') {
      return err(
        domainError(
          'CONFIRMATION_EXPIRED',
          'Le délai de confirmation (24 h) est dépassé. Veuillez passer une nouvelle commande.',
        ),
      )
    }

    if (order.status === 'confirmed' && order.buyerConfirmedAt) {
      return ok(this.toConfirmationView(order, true))
    }

    if (!verifyHashConstantTime(rawToken, order.confirmationTokenHash)) {
      return err(domainError('CONFIRMATION_INVALID', 'Lien de confirmation invalide.'))
    }

    if (this.clock.now() > order.confirmationExpiresAt || order.status !== 'pending_confirmation') {
      return err(
        domainError(
          'CONFIRMATION_EXPIRED',
          'Ce lien de confirmation a expiré. Veuillez recommander.',
        ),
      )
    }

    return ok(this.toConfirmationView(order, false))
  }

  /**
   * Confirmation atomique par POST (§9.2, T-CNF-01 & T-ORD-04).
   */
  public async confirmOrderByLink(
    orderNumber: string,
    rawToken: string,
  ): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findByOrderNumber(orderNumber)
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    if (order.status === 'cancelled') {
      return err(
        domainError(
          'CONFIRMATION_EXPIRED',
          'Cette commande a expiré ou a été annulée. Veuillez recommander.',
        ),
      )
    }

    if (order.status !== 'pending_confirmation') {
      return ok(order)
    }

    if (!verifyHashConstantTime(rawToken, order.confirmationTokenHash)) {
      return err(domainError('CONFIRMATION_INVALID', 'Lien de confirmation invalide.'))
    }

    const now = this.clock.now()
    if (now > order.confirmationExpiresAt) {
      return err(
        domainError('CONFIRMATION_EXPIRED', 'Le délai de confirmation est dépassé.'),
      )
    }

    return this.uow.run((tx) =>
      this.orders.confirmByBuyerLinkInTx(tx, order.id, now, order.isForSomeoneElse),
    )
  }

  public async confirmByAdmin(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly target: 'buyer' | 'recipient'
    readonly buyerMethod?: BuyerConfirmationMethod
    readonly recipientMethod?: RecipientConfirmationMethod
    readonly verificationCode?: string
    readonly adminId: string
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) {
      return err(domainError('NOT_FOUND', 'Commande introuvable.'))
    }

    if (
      input.target === 'buyer' &&
      input.buyerMethod === 'whatsapp' &&
      input.verificationCode !== undefined
    ) {
      if (!verifyHashConstantTime(input.verificationCode.trim(), order.confirmationCodeHash)) {
        return err(domainError('CONFIRMATION_INVALID', 'Code de confirmation WhatsApp invalide.'))
      }
    }

    const now = this.clock.now()
    return this.uow.run((tx) =>
      this.orders.confirmByAdminInTx(tx, {
        orderId: input.orderId,
        expectedVersion: input.expectedVersion,
        target: input.target,
        buyerMethod: input.buyerMethod,
        recipientMethod: input.recipientMethod,
        adminId: input.adminId,
        now,
      }),
    )
  }

  public async recordContactAttempt(input: {
    readonly orderId: string
    readonly target: 'buyer' | 'recipient'
    readonly channel: 'call' | 'whatsapp'
    readonly outcome: 'reached' | 'no_answer' | 'wrong_number'
    readonly note?: string | null
    readonly adminId: string
  }): Promise<Result<void, DomainError>> {
    await this.uow.run((tx) => this.orders.recordContactAttemptInTx(tx, input))
    return ok(undefined)
  }

  /**
   * Job périodique (§9.2, BR-CNF-05 & T-ORD-04) :
   * Annule les commandes non confirmées après confirmation_expires_at et libère leur stock.
   */
  public async expireUnconfirmedOrders(
    reputationThreshold = 2,
    limit = 50,
  ): Promise<{ readonly expiredCount: number; readonly expiredOrderIds: string[] }> {
    const now = this.clock.now()
    const expiredOrders = await this.uow.run(async (tx) => {
      const claimed = await this.orders.claimExpiredUnconfirmedOrdersInTx(
        tx,
        now,
        reputationThreshold,
        limit,
      )

      for (const order of claimed) {
        if (order.items.length > 0) {
          await this.inventory.release(
            tx,
            order.id,
            order.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
            { type: 'system', id: 'expireUnconfirmedOrders' },
          )
        }
      }

      return claimed
    })

    return {
      expiredCount: expiredOrders.length,
      expiredOrderIds: expiredOrders.map((o) => o.id),
    }
  }

  private toConfirmationView(order: OrderRecord, alreadyConfirmed: boolean): ConfirmationPageView {
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      buyerFirstName: order.buyerName.split(/\s+/)[0] ?? order.buyerName,
      recipientFirstName: order.recipientName.split(/\s+/)[0] ?? order.recipientName,
      isForSomeoneElse: order.isForSomeoneElse,
      deliveryCommune: order.deliveryCommune,
      totalFormatted: Money.of(order.totalXof).format(),
      confirmationExpiresAt: order.confirmationExpiresAt,
      alreadyConfirmed,
      items: order.items.map((i) => ({
        productName: i.productName,
        formatLabel: i.formatLabel,
        quantity: i.quantity,
        lineTotalFormatted: Money.of(i.lineTotalXof).format(),
      })),
    }
  }
}
