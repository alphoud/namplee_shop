import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'
import type {
  CancelReason,
  OrderPaymentStatus,
  OrderStatus,
  PaymentTiming,
  ShipmentFailureReason,
  ShipmentStatus,
} from './order-types'

export const ALLOWED_ORDER_TRANSITIONS: Readonly<Record<OrderStatus, ReadonlyArray<OrderStatus>>> = {
  pending_confirmation: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready_for_dispatch', 'cancelled'],
  ready_for_dispatch: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'delivery_failed'],
  delivery_failed: ['ready_for_dispatch', 'returned'],
  delivered: [],
  cancelled: [],
  returned: [],
}

export interface OrderTransitionState {
  readonly status: OrderStatus
  readonly buyerConfirmedAt: Date | null
  readonly recipientConfirmedAt: Date | null
  readonly paymentTiming: PaymentTiming
  readonly paymentStatus: OrderPaymentStatus
}

export interface OrderTransitionContext {
  readonly buyerConfirmedAt?: Date | null
  readonly recipientConfirmedAt?: Date | null
  readonly paymentStatus?: OrderPaymentStatus
  readonly cancelReason?: CancelReason | null
  readonly activeShipmentStatus?: ShipmentStatus | null
  readonly shipmentFailureReason?: ShipmentFailureReason | null
  readonly hasNewShipmentAttempt?: boolean
}

/**
 * Machine à états normative de commande (§7.1).
 * Toute transition absente de la matrice ou dont une garde échoue est rejetée avec INVALID_TRANSITION.
 */
export function validateOrderTransition(
  current: OrderTransitionState,
  target: OrderStatus,
  ctx: OrderTransitionContext = {},
): Result<void, DomainError> {
  const allowed = ALLOWED_ORDER_TRANSITIONS[current.status]
  if (!allowed.includes(target)) {
    return err(
      domainError(
        'INVALID_TRANSITION',
        `Transition interdite de "${current.status}" vers "${target}".`,
        { from: current.status, to: target },
      ),
    )
  }

  const buyerConfirmedAt = ctx.buyerConfirmedAt ?? current.buyerConfirmedAt
  const recipientConfirmedAt = ctx.recipientConfirmedAt ?? current.recipientConfirmedAt
  const paymentStatus = ctx.paymentStatus ?? current.paymentStatus

  if (target === 'confirmed' && !buyerConfirmedAt) {
    return err(
      domainError(
        'INVALID_TRANSITION',
        "La confirmation de l'acheteur est obligatoire avant de passer en confirmed (BR-CNF-02).",
      ),
    )
  }

  if (target === 'cancelled' && !ctx.cancelReason) {
    return err(
      domainError('INVALID_TRANSITION', "Un motif d'annulation est obligatoire."),
    )
  }

  if (target === 'out_for_delivery') {
    if (!recipientConfirmedAt) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Le destinataire doit être joint avant le départ en livraison (BR-CNF-03).',
        ),
      )
    }
    if (current.paymentTiming === 'before_dispatch' && paymentStatus !== 'paid') {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Une commande prépayée (before_dispatch) doit être payée avant expédition (BR-CNF-04).',
        ),
      )
    }
    if (ctx.activeShipmentStatus !== 'assigned' && ctx.activeShipmentStatus !== 'picked_up') {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Une expédition assignée (livreur interne ou prestataire) est requise avant départ.',
        ),
      )
    }
  }

  if (target === 'delivered') {
    if (ctx.activeShipmentStatus !== 'delivered') {
      return err(
        domainError('INVALID_TRANSITION', "L'expédition doit être marquée comme livrée."),
      )
    }
    if (
      paymentStatus !== 'paid' &&
      paymentStatus !== 'partially_refunded' &&
      paymentStatus !== 'refunded'
    ) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Le règlement doit être enregistré pour clôturer la commande en delivered.',
        ),
      )
    }
  }

  if (target === 'delivery_failed') {
    if (ctx.activeShipmentStatus !== 'failed' || !ctx.shipmentFailureReason) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          "Un motif d'échec de livraison est obligatoire pour passer en delivery_failed.",
        ),
      )
    }
  }

  if (current.status === 'delivery_failed' && target === 'ready_for_dispatch') {
    if (!ctx.hasNewShipmentAttempt) {
      return err(
        domainError(
          'INVALID_TRANSITION',
          'Une nouvelle tentative de livraison nécessite une nouvelle expédition.',
        ),
      )
    }
  }

  return ok(undefined)
}

/**
 * Calcule le statut de paiement dérivé d'une commande (§7.3, BR-PAY-04).
 */
export function deriveOrderPaymentStatus(params: {
  readonly totalXof: number
  readonly succeededPaymentsXof: number
  readonly succeededRefundsXof: number
  readonly hasPendingVerification: boolean
}): OrderPaymentStatus {
  const netPaid = params.succeededPaymentsXof - params.succeededRefundsXof

  if (params.succeededPaymentsXof > 0 && netPaid <= 0) {
    return 'refunded'
  }
  if (params.succeededRefundsXof > 0 && netPaid > 0 && netPaid < params.totalXof) {
    return 'partially_refunded'
  }
  if (netPaid >= params.totalXof && params.totalXof > 0) {
    return 'paid'
  }
  if (params.hasPendingVerification) {
    return 'pending_verification'
  }
  return 'unpaid'
}
