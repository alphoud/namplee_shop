import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getContainer } from '@/config/container'
import { domainError, isUuid, uuidv7 } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../../_lib/http'
import { loadSellerLegalSnapshot, recordAdminAudit, requireAdminSession } from '../../../_lib/auth'

export const dynamic = 'force-dynamic'

const orderActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('confirm_buyer'),
    expectedVersion: z.number().int().min(0),
    method: z.enum(['whatsapp', 'phone_call', 'in_person']),
    verificationCode: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('confirm_recipient'),
    expectedVersion: z.number().int().min(0),
    method: z.enum(['phone_call', 'whatsapp', 'same_as_buyer']).default('phone_call'),
  }),
  z.object({
    action: z.literal('contact_attempt'),
    target: z.enum(['buyer', 'recipient']),
    channel: z.enum(['call', 'whatsapp']),
    outcome: z.enum(['reached', 'no_answer', 'wrong_number']),
    note: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal('advance_preparation'),
    expectedVersion: z.number().int().min(0),
    toStatus: z.enum(['preparing', 'ready_for_dispatch']),
  }),
  z.object({
    action: z.literal('assign_shipment'),
    method: z.enum(['internal_courier', 'external_provider', 'pickup']),
    courierId: z.string().nullable().optional(),
    courierName: z.string().nullable().optional(),
    courierPhoneE164: z.string().nullable().optional(),
    providerCode: z.string().nullable().optional(),
    providerReference: z.string().nullable().optional(),
    providerTrackingUrl: z.string().nullable().optional(),
    costXof: z.number().int().min(0).nullable().optional(),
  }),
  z.object({
    action: z.literal('record_payment'),
    method: z.enum(['cash', 'wave_transfer', 'orange_money_transfer', 'bank_transfer', 'other']),
    amountXof: z.number().int().positive(),
    manualReference: z.string().max(120).nullable().optional(),
    shipmentId: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal('dispatch'),
    expectedVersion: z.number().int().min(0),
  }),
  z.object({
    action: z.literal('complete_delivery'),
    expectedVersion: z.number().int().min(0),
    proofNote: z.string().max(300).nullable().optional(),
    codPayment: z
      .object({
        method: z.enum(['cash', 'wave_transfer', 'orange_money_transfer', 'bank_transfer', 'other']),
        amountXof: z.number().int().positive(),
        manualReference: z.string().max(120).nullable().optional(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal('fail_delivery'),
    expectedVersion: z.number().int().min(0),
    failureReason: z.enum([
      'recipient_unreachable',
      'address_not_found',
      'refused',
      'recipient_absent',
      'rescheduled',
      'other',
    ]),
    note: z.string().max(300).nullable().optional(),
  }),
  z.object({
    action: z.literal('retry_delivery'),
    expectedVersion: z.number().int().min(0),
  }),
  z.object({
    action: z.literal('return_to_workshop'),
    expectedVersion: z.number().int().min(0),
    intact: z.boolean(),
  }),
  z.object({
    action: z.literal('cancel'),
    expectedVersion: z.number().int().min(0),
    reason: z.enum([
      'buyer_request',
      'unconfirmed_timeout',
      'unreachable',
      'out_of_stock',
      'fraud_suspected',
      'admin_other',
    ]),
    note: z.string().max(300).nullable().optional(),
  }),
  z.object({
    action: z.literal('issue_invoice'),
  }),
  z.object({
    action: z.literal('issue_credit_note'),
    refundAmountXof: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  }),
])

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const { id } = await context.params
  if (!isUuid(id)) {
    return jsonError(domainError('VALIDATION_ERROR', 'Identifiant commande invalide.'))
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = orderActionSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Action invalide.'),
    )
  }

  const container = getContainer()
  const admin = auth.value
  const input = parsed.data

  switch (input.action) {
    case 'confirm_buyer': {
      const res = await container.orderConfirmationService.confirmByAdmin({
        orderId: id,
        expectedVersion: input.expectedVersion,
        target: 'buyer',
        buyerMethod: input.method,
        verificationCode: input.verificationCode,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({ admin, action: 'order.confirm_buyer', entityType: 'order', entityId: id })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'confirm_recipient': {
      const res = await container.orderConfirmationService.confirmByAdmin({
        orderId: id,
        expectedVersion: input.expectedVersion,
        target: 'recipient',
        recipientMethod: input.method,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({ admin, action: 'order.confirm_recipient', entityType: 'order', entityId: id })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'contact_attempt': {
      const res = await container.orderConfirmationService.recordContactAttempt({
        orderId: id,
        target: input.target,
        channel: input.channel,
        outcome: input.outcome,
        note: input.note ?? null,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      return NextResponse.json({ ok: true }, { status: 200 })
    }

    case 'advance_preparation': {
      const res = await container.orderOperationsService.advancePreparation({
        orderId: id,
        expectedVersion: input.expectedVersion,
        toStatus: input.toStatus,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: `order.${input.toStatus}`,
        entityType: 'order',
        entityId: id,
      })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'assign_shipment': {
      const res = await container.orderOperationsService.assignShipment({
        orderId: id,
        method: input.method,
        courierId: input.courierId ?? null,
        courierName: input.courierName ?? null,
        courierPhoneE164: input.courierPhoneE164 ?? null,
        providerCode: input.providerCode ?? null,
        providerReference: input.providerReference ?? null,
        providerTrackingUrl: input.providerTrackingUrl ?? null,
        costXof: input.costXof ?? null,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.assign_shipment',
        entityType: 'order',
        entityId: id,
        diff: { method: input.method, courierId: input.courierId, providerCode: input.providerCode },
      })
      return NextResponse.json({ shipment: res.value }, { status: 200 })
    }

    case 'record_payment': {
      const res = await container.orderOperationsService.recordManualPayment({
        orderId: id,
        method: input.method,
        amountXof: input.amountXof,
        manualReference: input.manualReference ?? null,
        shipmentId: input.shipmentId ?? null,
        idempotencyKey: uuidv7(),
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.record_payment',
        entityType: 'order',
        entityId: id,
        diff: { amountXof: input.amountXof, method: input.method },
      })
      return NextResponse.json(res.value, { status: 200 })
    }

    case 'dispatch': {
      const res = await container.orderOperationsService.dispatchOrder({
        orderId: id,
        expectedVersion: input.expectedVersion,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({ admin, action: 'order.dispatch', entityType: 'order', entityId: id })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'complete_delivery': {
      const sellerProfile = await loadSellerLegalSnapshot()
      const res = await container.orderOperationsService.completeDelivery({
        orderId: id,
        expectedVersion: input.expectedVersion,
        adminId: admin.id,
        sellerProfile,
        proofNote: input.proofNote ?? null,
        codPayment: input.codPayment
          ? { ...input.codPayment, idempotencyKey: uuidv7() }
          : undefined,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.complete_delivery',
        entityType: 'order',
        entityId: id,
        diff: { receiptNumber: res.value.receipt.number },
      })
      return NextResponse.json(res.value, { status: 200 })
    }

    case 'fail_delivery': {
      const res = await container.orderOperationsService.failDelivery({
        orderId: id,
        expectedVersion: input.expectedVersion,
        failureReason: input.failureReason,
        note: input.note ?? null,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.fail_delivery',
        entityType: 'order',
        entityId: id,
        diff: { failureReason: input.failureReason },
      })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'retry_delivery': {
      const res = await container.orderOperationsService.retryFailedDelivery({
        orderId: id,
        expectedVersion: input.expectedVersion,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({ admin, action: 'order.retry_delivery', entityType: 'order', entityId: id })
      return NextResponse.json(res.value, { status: 200 })
    }

    case 'return_to_workshop': {
      const res = await container.orderOperationsService.returnFailedDeliveryToWorkshop({
        orderId: id,
        expectedVersion: input.expectedVersion,
        intact: input.intact,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.return_to_workshop',
        entityType: 'order',
        entityId: id,
        diff: { intact: input.intact },
      })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'cancel': {
      const res = await container.orderOperationsService.cancelOrder({
        orderId: id,
        expectedVersion: input.expectedVersion,
        reason: input.reason,
        note: input.note ?? null,
        actorType: 'admin',
        actorId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.cancel',
        entityType: 'order',
        entityId: id,
        diff: { reason: input.reason },
      })
      return NextResponse.json({ order: res.value }, { status: 200 })
    }

    case 'issue_invoice': {
      if (admin.role !== 'owner' && admin.role !== 'manager') {
        return jsonError(
          domainError('FORBIDDEN', 'Seuls owner et manager peuvent émettre une facture fiscale.'),
        )
      }
      const sellerProfile = await loadSellerLegalSnapshot()
      const res = await container.orderOperationsService.issueOrderInvoice({
        orderId: id,
        sellerProfile,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.issue_invoice',
        entityType: 'commercial_document',
        entityId: res.value.id,
        diff: { orderId: id, number: res.value.number },
      })
      return NextResponse.json({ document: res.value }, { status: 201 })
    }

    case 'issue_credit_note': {
      if (admin.role !== 'owner' && admin.role !== 'manager') {
        return jsonError(
          domainError('FORBIDDEN', 'Seuls owner et manager peuvent émettre un avoir fiscal.'),
        )
      }
      const sellerProfile = await loadSellerLegalSnapshot()
      const res = await container.orderOperationsService.issueOrderCreditNote({
        orderId: id,
        refundAmountXof: input.refundAmountXof,
        reason: input.reason,
        sellerProfile,
        adminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)
      await recordAdminAudit({
        admin,
        action: 'order.issue_credit_note',
        entityType: 'commercial_document',
        entityId: res.value.id,
        diff: { orderId: id, number: res.value.number, refundAmountXof: input.refundAmountXof },
      })
      return NextResponse.json({ document: res.value }, { status: 201 })
    }
  }
}
