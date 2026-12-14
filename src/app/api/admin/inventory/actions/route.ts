import { eq } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { backInStockRequests } from '@/adapters/db/drizzle/schema'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../../../_lib/http'
import { recordAdminAudit, requireAdminSession } from '../../_lib/auth'

export const dynamic = 'force-dynamic'

const inventoryActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('production'),
    variantId: z.string().refine(isUuid, 'Variante invalide'),
    lotCode: z.string().trim().min(2).max(60),
    quantity: z.number().int().positive(),
    producedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date YYYY-MM-DD requise'),
    bestBeforeOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    notes: z.string().max(400).nullable().optional(),
  }),
  z.object({
    action: z.literal('adjust'),
    variantId: z.string().refine(isUuid, 'Variante invalide'),
    countedOnHand: z.number().int().min(0),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal('loss'),
    variantId: z.string().refine(isUuid, 'Variante invalide'),
    quantity: z.number().int().positive(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal('mark_back_in_stock_notified'),
    requestId: z.string().refine(isUuid, 'Identifiant invalide'),
  }),
])

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = inventoryActionSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Action stock invalide.'),
    )
  }

  const container = getContainer()
  const admin = auth.value
  const input = parsed.data

  switch (input.action) {
    case 'production': {
      // S'assure que le niveau existe pour la variante
      const payload = await container.getPayloadClient()
      const variantDoc = (await payload
        .findByID({
          collection: 'product_variants',
          id: input.variantId,
          overrideAccess: true,
        })
        .catch(() => null)) as { sku?: string } | null
      if (variantDoc?.sku) {
        await container.inventoryRepository.ensureLevel(input.variantId, variantDoc.sku)
      }

      const res = await container.inventoryService.recordProductionBatch({
        variantId: input.variantId,
        lotCode: input.lotCode,
        quantity: input.quantity,
        producedOn: input.producedOn,
        bestBefore: input.bestBeforeOn ?? null,
        notes: input.notes ?? null,
        createdByAdminId: admin.id,
      })
      if (!res.ok) return jsonError(res.error)

      await recordAdminAudit({
        admin,
        action: 'inventory.production',
        entityType: 'variant',
        entityId: input.variantId,
        diff: { lotCode: input.lotCode, quantity: input.quantity },
      })
      return NextResponse.json(res.value, { status: 201 })
    }

    case 'adjust': {
      const res = await container.inventoryService.adjustStock({
        variantId: input.variantId,
        countedOnHand: input.countedOnHand,
        reason: input.reason,
        actor: { type: 'admin', id: admin.id },
      })
      if (!res.ok) return jsonError(res.error)

      await recordAdminAudit({
        admin,
        action: 'inventory.adjust',
        entityType: 'variant',
        entityId: input.variantId,
        diff: { countedOnHand: input.countedOnHand, reason: input.reason },
      })
      return NextResponse.json({ level: res.value }, { status: 200 })
    }

    case 'loss': {
      const res = await container.inventoryService.recordLoss({
        variantId: input.variantId,
        quantity: input.quantity,
        reason: input.reason,
        actor: { type: 'admin', id: admin.id },
      })
      if (!res.ok) return jsonError(res.error)

      await recordAdminAudit({
        admin,
        action: 'inventory.loss',
        entityType: 'variant',
        entityId: input.variantId,
        diff: { quantity: input.quantity, reason: input.reason },
      })
      return NextResponse.json({ level: res.value }, { status: 200 })
    }

    case 'mark_back_in_stock_notified': {
      const db = getCommerceDb()
      await db
        .update(backInStockRequests)
        .set({ status: 'notified', notifiedAt: new Date() })
        .where(eq(backInStockRequests.id, input.requestId))
      return NextResponse.json({ ok: true }, { status: 200 })
    }
  }
}
