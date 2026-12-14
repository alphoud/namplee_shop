import { sql } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'
import { jsonError } from '../../_lib/http'
import { requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const db = getCommerceDb()
  const container = getContainer()
  const now = new Date()
  const urgentThreshold = new Date(now.getTime() + 4 * 60 * 60 * 1000)

  const [statusCountsRes, urgentRes, stockRes, unremitted] = await Promise.all([
    db.execute<{ status: string; count: number }>(sql`
      SELECT status, COUNT(*)::int AS count
        FROM commerce.orders
       GROUP BY status
    `),
    db.execute<{ count: number }>(sql`
      SELECT COUNT(*)::int AS count
        FROM commerce.orders
       WHERE status = 'pending_confirmation'
         AND confirmation_expires_at <= ${urgentThreshold}
    `),
    db.execute<{ low_count: number; out_count: number }>(sql`
      SELECT
        COUNT(*) FILTER (WHERE (on_hand - reserved) > 0 AND (on_hand - reserved) <= low_stock_threshold)::int AS low_count,
        COUNT(*) FILTER (WHERE (on_hand - reserved) <= 0)::int AS out_count
      FROM commerce.inventory_levels
    `),
    container.orderOperationsService.listUnremittedCourierCash(),
  ])

  const byStatus = new Map(statusCountsRes.rows.map((r) => [r.status, r.count]))
  const unremittedTotalXof = unremitted.reduce((sum, s) => sum + (s.cashCollectedXof ?? 0), 0)

  return NextResponse.json(
    {
      admin: auth.value,
      counters: {
        pendingConfirmation: byStatus.get('pending_confirmation') ?? 0,
        urgentPendingConfirmation: urgentRes.rows[0]?.count ?? 0,
        confirmed: byStatus.get('confirmed') ?? 0,
        preparing: byStatus.get('preparing') ?? 0,
        readyForDispatch: byStatus.get('ready_for_dispatch') ?? 0,
        outForDelivery: byStatus.get('out_for_delivery') ?? 0,
        deliveryFailed: byStatus.get('delivery_failed') ?? 0,
        delivered: byStatus.get('delivered') ?? 0,
        lowStockCount: stockRes.rows[0]?.low_count ?? 0,
        outOfStockCount: stockRes.rows[0]?.out_count ?? 0,
        unremittedShipmentsCount: unremitted.length,
        unremittedCashTotalXof: unremittedTotalXof,
        unremittedCashTotalFormatted: Money.of(unremittedTotalXof).format(),
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
