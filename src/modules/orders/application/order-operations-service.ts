import type { InventoryRepository } from '@/modules/inventory'
import {
  isFormalBillingActive,
  type CommercialDocumentService,
  type IssuedCommercialDocument,
  type SellerLegalSnapshot,
} from '@/modules/legal'
import type { PromotionRepository } from '@/modules/promotions'
import {
  domainError,
  err,
  ok,
  type Clock,
  type DomainError,
  type Result,
  type UnitOfWork,
} from '@/modules/shared'
import { validateOrderTransition } from '../domain/order-state-machine'
import type {
  CancelReason,
  ManualPaymentMethod,
  OrderPaymentStatus,
  OrderRecord,
  ShipmentFailureReason,
  ShipmentMethod,
  ShipmentRecord,
} from '../domain/order-types'
import type { OrderRepository } from '../ports/order-repository'

class OpsRollbackError extends Error {
  constructor(public readonly domainError: DomainError) {
    super(domainError.message)
  }
}

export class OrderOperationsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryRepository,
    private readonly documents: CommercialDocumentService,
    private readonly clock: Clock,
    private readonly promotions?: PromotionRepository,
  ) {}

  public async advancePreparation(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly toStatus: 'preparing' | 'ready_for_dispatch'
    readonly adminId: string
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const check = validateOrderTransition(order, input.toStatus)
    if (!check.ok) return check

    return this.uow.run((tx) =>
      this.orders.updateStatusOptimisticInTx(tx, {
        orderId: order.id,
        expectedVersion: input.expectedVersion,
        allowedFrom: [order.status],
        toStatus: input.toStatus,
        actorType: 'admin',
        actorId: input.adminId,
      }),
    )
  }

  public async cancelOrder(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly reason: CancelReason
    readonly note?: string | null
    readonly actorType: 'admin' | 'customer' | 'system'
    readonly actorId: string | null
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const check = validateOrderTransition(order, 'cancelled', { cancelReason: input.reason })
    if (!check.ok) return check

    const now = this.clock.now()
    try {
      const updated = await this.uow.run(async (tx) => {
        const res = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['pending_confirmation', 'confirmed', 'preparing', 'ready_for_dispatch'],
          toStatus: 'cancelled',
          patch: {
            cancelReason: input.reason,
            cancelNote: input.note ?? null,
            cancelledAt: now,
          },
          actorType: input.actorType,
          actorId: input.actorId,
          eventData: { reason: input.reason, note: input.note ?? null },
          outboxEvent: {
            eventType: 'order.cancelled',
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              buyerName: order.buyerName,
              buyerEmail: order.buyerEmail,
              locale: order.locale,
              reason: input.reason,
            },
          },
        })
        if (!res.ok) throw new OpsRollbackError(res.error)

        if (order.items.length > 0) {
          await this.inventory.release(
            tx,
            order.id,
            order.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
            { type: input.actorType, id: input.actorId },
          )
        }

        const activeShipment = await this.orders.getActiveShipmentInTx(tx, order.id)
        if (activeShipment) {
          await this.orders.updateShipmentStatusInTx(tx, {
            shipmentId: activeShipment.id,
            status: 'cancelled',
            now,
          })
        }

        if (this.promotions) {
          await this.promotions.releaseRedemptionByOrderInTx(tx, order.id, now)
        }

        return res.value
      })

      return ok(updated)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async assignShipment(input: {
    readonly orderId: string
    readonly method: ShipmentMethod
    readonly courierId?: string | null
    readonly courierName?: string | null
    readonly courierPhoneE164?: string | null
    readonly providerCode?: string | null
    readonly providerReference?: string | null
    readonly providerTrackingUrl?: string | null
    readonly costXof?: number | null
    readonly adminId: string
  }): Promise<Result<ShipmentRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    if (input.method === 'internal_courier' && !input.courierId) {
      return err(
        domainError('VALIDATION_ERROR', 'Un livreur interne doit être sélectionné.'),
      )
    }
    if (input.method === 'external_provider' && !input.providerCode) {
      return err(
        domainError('VALIDATION_ERROR', 'Un prestataire (ex. yango) doit être renseigné.'),
      )
    }

    const cashToCollectXof =
      order.paymentTiming === 'on_delivery' && order.paymentStatus !== 'paid'
        ? order.totalXof
        : 0

    const shipment = await this.uow.run((tx) =>
      this.orders.assignShipmentInTx(tx, {
        ...input,
        cashToCollectXof,
      }),
    )
    return ok(shipment)
  }

  public async dispatchOrder(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly adminId: string
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const activeShipment = await this.orders.getActiveShipment(order.id)
    const check = validateOrderTransition(order, 'out_for_delivery', {
      activeShipmentStatus: activeShipment?.status ?? null,
    })
    if (!check.ok) return check

    const now = this.clock.now()
    try {
      const updated = await this.uow.run(async (tx) => {
        const res = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['ready_for_dispatch'],
          toStatus: 'out_for_delivery',
          patch: { dispatchedAt: now },
          actorType: 'admin',
          actorId: input.adminId,
          outboxEvent: {
            eventType: 'order.out_for_delivery',
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              buyerName: order.buyerName,
              buyerEmail: order.buyerEmail,
              locale: order.locale,
              courierName: activeShipment?.courierName ?? activeShipment?.providerCode ?? 'notre livreur',
              courierPhone: activeShipment?.courierPhoneE164 ?? '',
              trackingUrl: activeShipment?.providerTrackingUrl ?? '',
            },
          },
        })
        if (!res.ok) throw new OpsRollbackError(res.error)

        if (activeShipment) {
          await this.orders.updateShipmentStatusInTx(tx, {
            shipmentId: activeShipment.id,
            status: 'picked_up',
            now,
          })
        }

        if (order.items.length > 0) {
          await this.inventory.dispatch(
            tx,
            order.id,
            order.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
            { type: 'admin', id: input.adminId },
          )
        }

        return res.value
      })
      return ok(updated)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async recordManualPayment(input: {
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
  }): Promise<Result<{ readonly paymentId: string; readonly paymentStatus: OrderPaymentStatus }, DomainError>> {
    if (!Number.isSafeInteger(input.amountXof) || input.amountXof <= 0) {
      return err(domainError('VALIDATION_ERROR', 'Le montant du paiement doit être un entier positif.'))
    }

    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const now = this.clock.now()
    const result = await this.uow.run((tx) =>
      this.orders.recordManualPaymentInTx(tx, input, order.totalXof, now),
    )

    return ok({
      paymentId: result.paymentId,
      paymentStatus: result.derivedPaymentStatus,
    })
  }

  public async completeDelivery(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly adminId: string
    readonly sellerProfile: SellerLegalSnapshot
    readonly proofNote?: string | null
    readonly codPayment?: {
      readonly method: ManualPaymentMethod
      readonly amountXof: number
      readonly manualReference?: string | null
      readonly idempotencyKey: string
    }
  }): Promise<Result<{ readonly order: OrderRecord; readonly receipt: IssuedCommercialDocument }, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const activeShipment = await this.orders.getActiveShipment(order.id)
    if (!activeShipment) {
      return err(domainError('INVALID_TRANSITION', 'Aucune expédition active pour cette commande.'))
    }

    const now = this.clock.now()
    try {
      const outcome = await this.uow.run(async (tx) => {
        let effectivePaymentStatus: OrderPaymentStatus = order.paymentStatus
        if (input.codPayment) {
          const payRes = await this.orders.recordManualPaymentInTx(
            tx,
            {
              orderId: order.id,
              method: input.codPayment.method,
              amountXof: input.codPayment.amountXof,
              manualReference: input.codPayment.manualReference ?? null,
              shipmentId: activeShipment.id,
              idempotencyKey: input.codPayment.idempotencyKey,
              adminId: input.adminId,
            },
            order.totalXof,
            now,
          )
          effectivePaymentStatus = payRes.derivedPaymentStatus
        }

        const check = validateOrderTransition(order, 'delivered', {
          activeShipmentStatus: 'delivered',
          paymentStatus: effectivePaymentStatus,
        })
        if (!check.ok) throw new OpsRollbackError(check.error)

        await this.orders.updateShipmentStatusInTx(tx, {
          shipmentId: activeShipment.id,
          status: 'delivered',
          proofNote: input.proofNote ?? null,
          now,
        })

        const orderRes = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['out_for_delivery'],
          toStatus: 'delivered',
          patch: { deliveredAt: now },
          actorType: 'admin',
          actorId: input.adminId,
          outboxEvent: {
            eventType: 'order.delivered',
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              buyerName: order.buyerName,
              buyerEmail: order.buyerEmail,
              locale: order.locale,
            },
          },
        })
        if (!orderRes.ok) throw new OpsRollbackError(orderRes.error)

        await this.orders.incrementReputationOutcomeInTx(tx, order.buyerPhoneE164, 'delivered', 2)

        const docRes = isFormalBillingActive(input.sellerProfile, now)
          ? await this.documents.issueInvoice(tx, order, input.sellerProfile)
          : await this.documents.issueOrderReceipt(tx, order, input.sellerProfile)
        if (!docRes.ok) throw new OpsRollbackError(docRes.error)

        return { order: orderRes.value, receipt: docRes.value }
      })

      return ok(outcome)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async failDelivery(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly failureReason: ShipmentFailureReason
    readonly note?: string | null
    readonly adminId: string
    readonly reputationThreshold?: number
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const activeShipment = await this.orders.getActiveShipment(order.id)
    if (!activeShipment) {
      return err(domainError('INVALID_TRANSITION', 'Aucune expédition active à marquer en échec.'))
    }

    const check = validateOrderTransition(order, 'delivery_failed', {
      activeShipmentStatus: 'failed',
      shipmentFailureReason: input.failureReason,
    })
    if (!check.ok) return check

    const now = this.clock.now()
    try {
      const updated = await this.uow.run(async (tx) => {
        await this.orders.updateShipmentStatusInTx(tx, {
          shipmentId: activeShipment.id,
          status: 'failed',
          failureReason: input.failureReason,
          proofNote: input.note ?? null,
          now,
        })

        const orderRes = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['out_for_delivery'],
          toStatus: 'delivery_failed',
          actorType: 'admin',
          actorId: input.adminId,
          eventData: { failureReason: input.failureReason, note: input.note ?? null },
          outboxEvent: {
            eventType: 'order.delivery_failed',
            payload: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              failureReason: input.failureReason,
            },
          },
        })
        if (!orderRes.ok) throw new OpsRollbackError(orderRes.error)

        await this.orders.incrementReputationOutcomeInTx(
          tx,
          order.buyerPhoneE164,
          'failed_delivery',
          input.reputationThreshold ?? 2,
        )

        return orderRes.value
      })

      return ok(updated)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async retryFailedDelivery(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly adminId: string
  }): Promise<Result<{ readonly order: OrderRecord; readonly shipment: ShipmentRecord }, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const check = validateOrderTransition(order, 'ready_for_dispatch', {
      hasNewShipmentAttempt: true,
    })
    if (!check.ok) return check

    try {
      const outcome = await this.uow.run(async (tx) => {
        const cashToCollect =
          order.paymentTiming === 'on_delivery' && order.paymentStatus !== 'paid'
            ? order.totalXof
            : 0
        const shipment = await this.orders.createRetryShipmentInTx(tx, order.id, cashToCollect)

        // §7.1 : ré-entrée logique (on_hand += q via return_restock puis reservation reserved += q)
        if (order.items.length > 0) {
          const stockLines = order.items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          }))
          await this.inventory.restockReturn(tx, order.id, stockLines, {
            type: 'admin',
            id: input.adminId,
          })
          const res = await this.inventory.reserve(tx, order.id, stockLines)
          if (!res.ok) throw new OpsRollbackError(res.error)
        }

        const orderRes = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['delivery_failed'],
          toStatus: 'ready_for_dispatch',
          actorType: 'admin',
          actorId: input.adminId,
          eventData: { retryAttemptNo: shipment.attemptNo },
        })
        if (!orderRes.ok) throw new OpsRollbackError(orderRes.error)

        return { order: orderRes.value, shipment }
      })

      return ok(outcome)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async returnFailedDeliveryToWorkshop(input: {
    readonly orderId: string
    readonly expectedVersion: number
    readonly intact: boolean
    readonly lossReason?: string
    readonly adminId: string
  }): Promise<Result<OrderRecord, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const check = validateOrderTransition(order, 'returned')
    if (!check.ok) return check

    try {
      const updated = await this.uow.run(async (tx) => {
        const orderRes = await this.orders.updateStatusOptimisticInTx(tx, {
          orderId: order.id,
          expectedVersion: input.expectedVersion,
          allowedFrom: ['delivery_failed'],
          toStatus: 'returned',
          actorType: 'admin',
          actorId: input.adminId,
          eventData: { intact: input.intact },
        })
        if (!orderRes.ok) throw new OpsRollbackError(orderRes.error)

        if (order.items.length > 0 && input.intact) {
          await this.inventory.restockReturn(
            tx,
            order.id,
            order.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
            { type: 'admin', id: input.adminId },
          )
        }

        return orderRes.value
      })
      return ok(updated)
    } catch (error) {
      if (error instanceof OpsRollbackError) return err(error.domainError)
      throw error
    }
  }

  public async remitCourierCash(
    shipmentId: string,
    adminId: string,
  ): Promise<Result<ShipmentRecord, DomainError>> {
    const now = this.clock.now()
    return this.uow.run((tx) => this.orders.remitCourierCashInTx(tx, shipmentId, adminId, now))
  }

  public async listUnremittedCourierCash(): Promise<ShipmentRecord[]> {
    return this.orders.listUnremittedCourierCash()
  }

  public async issueOrderInvoice(input: {
    readonly orderId: string
    readonly sellerProfile: SellerLegalSnapshot
    readonly adminId: string
  }): Promise<Result<IssuedCommercialDocument, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    if (
      order.status !== 'delivered' &&
      order.paymentStatus !== 'paid' &&
      order.paymentStatus !== 'partially_refunded' &&
      order.paymentStatus !== 'refunded'
    ) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Une facture fiscale ne peut être émise que sur une commande payée ou livrée.',
        ),
      )
    }

    const existingDocs = await this.orders.listCommercialDocuments(order.id)
    if (existingDocs.some((d) => d.type === 'invoice')) {
      return err(domainError('CONFLICT', 'Une facture existe déjà pour cette commande.'))
    }

    return this.uow.run((tx) => this.documents.issueInvoice(tx, order, input.sellerProfile))
  }

  public async issueOrderCreditNote(input: {
    readonly orderId: string
    readonly refundAmountXof: number
    readonly reason: string
    readonly sellerProfile: SellerLegalSnapshot
    readonly adminId: string
  }): Promise<Result<IssuedCommercialDocument, DomainError>> {
    const order = await this.orders.findById(input.orderId)
    if (!order) return err(domainError('NOT_FOUND', 'Commande introuvable.'))

    const existingDocs = await this.orders.listCommercialDocuments(order.id)
    const invoice = existingDocs.find((d) => d.type === 'invoice')

    return this.uow.run((tx) =>
      this.documents.issueCreditNote(tx, {
        order,
        seller: input.sellerProfile,
        refundAmountXof: input.refundAmountXof,
        reason: input.reason,
        originalInvoiceNumber: invoice?.number ?? null,
      }),
    )
  }
}
