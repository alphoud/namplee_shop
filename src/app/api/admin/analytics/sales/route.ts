import { sql } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { Money } from '@/modules/shared'
import { jsonError } from '../../../_lib/http'
import { requireAdminSession } from '../../_lib/auth'

export const dynamic = 'force-dynamic'

function csvCell(val: string | number | null | undefined): string {
  const s = val == null ? '' : String(val)
  if (/[",\n\r;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

/**
 * Tableau de bord de ventes & export comptable OHADA (Phase 5 — §17).
 * Strictement réservé à owner & manager (§9.3 : atelier reçoit 403 FORBIDDEN).
 */
export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager'])
  if (!auth.ok) return jsonError(auth.error)

  const daysParam = request.nextUrl.searchParams.get('days') ?? '30'
  const format = request.nextUrl.searchParams.get('format') ?? 'json'

  const daysNum =
    daysParam === 'all'
      ? null
      : daysParam === '7'
        ? 7
        : daysParam === '90'
          ? 90
          : 30

  const sinceDate =
    daysNum !== null ? new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000) : new Date(0)

  const db = getCommerceDb()

  const [kpiRes, netCashRes, diasporaRes, zonesRes, methodsRes, topVariantsRes] = await Promise.all([
    db.execute<{
      total_orders: number
      confirmed_orders: number
      delivered_orders: number
      cancelled_orders: number
      expired_cancelled: number
      delivered_gross_xof: number
      discounts_xof: number
      tax_included_xof: number
    }>(sql`
      SELECT
        COUNT(*)::int AS total_orders,
        COUNT(*) FILTER (WHERE buyer_confirmed_at IS NOT NULL)::int AS confirmed_orders,
        COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_orders,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders,
        COUNT(*) FILTER (WHERE status = 'cancelled' AND cancel_reason = 'unconfirmed_timeout')::int AS expired_cancelled,
        COALESCE(SUM(total_xof) FILTER (WHERE status = 'delivered'), 0)::int AS delivered_gross_xof,
        COALESCE(SUM(discount_xof) FILTER (WHERE status <> 'cancelled'), 0)::int AS discounts_xof,
        COALESCE(SUM(tax_included_xof) FILTER (WHERE status = 'delivered'), 0)::int AS tax_included_xof
      FROM commerce.orders
      WHERE placed_at >= ${sinceDate}
    `),
    db.execute<{
      paid_in_xof: number
      refunded_out_xof: number
    }>(sql`
      SELECT
        COALESCE(SUM(p.amount_xof) FILTER (WHERE p.direction = 'payment'), 0)::int AS paid_in_xof,
        COALESCE(SUM(p.amount_xof) FILTER (WHERE p.direction = 'refund'), 0)::int AS refunded_out_xof
      FROM commerce.payments p
      INNER JOIN commerce.orders o ON o.id = p.order_id
      WHERE p.status = 'succeeded'
        AND o.placed_at >= ${sinceDate}
    `),
    db.execute<{
      is_for_someone_else: boolean
      orders_count: number
      revenue_xof: number
    }>(sql`
      SELECT
        is_for_someone_else,
        COUNT(*)::int AS orders_count,
        COALESCE(SUM(total_xof) FILTER (WHERE status <> 'cancelled'), 0)::int AS revenue_xof
      FROM commerce.orders
      WHERE placed_at >= ${sinceDate}
      GROUP BY is_for_someone_else
    `),
    db.execute<{
      zone_name: string
      orders_count: number
      revenue_xof: number
    }>(sql`
      SELECT
        delivery_zone_name AS zone_name,
        COUNT(*)::int AS orders_count,
        COALESCE(SUM(total_xof) FILTER (WHERE status <> 'cancelled'), 0)::int AS revenue_xof
      FROM commerce.orders
      WHERE placed_at >= ${sinceDate}
      GROUP BY delivery_zone_name
      ORDER BY revenue_xof DESC
      LIMIT 15
    `),
    db.execute<{
      payment_method: string
      orders_count: number
      revenue_xof: number
    }>(sql`
      SELECT
        payment_method,
        COUNT(*)::int AS orders_count,
        COALESCE(SUM(total_xof) FILTER (WHERE status <> 'cancelled'), 0)::int AS revenue_xof
      FROM commerce.orders
      WHERE placed_at >= ${sinceDate}
      GROUP BY payment_method
      ORDER BY revenue_xof DESC
    `),
    db.execute<{
      sku: string
      product_name: string
      format_label: string
      units_sold: number
      revenue_xof: number
    }>(sql`
      SELECT
        oi.sku,
        oi.product_name,
        oi.format_label,
        COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
        COALESCE(SUM(oi.line_total_xof), 0)::int AS revenue_xof
      FROM commerce.order_items oi
      INNER JOIN commerce.orders o ON o.id = oi.order_id
      WHERE o.status <> 'cancelled'
        AND o.placed_at >= ${sinceDate}
      GROUP BY oi.sku, oi.product_name, oi.format_label
      ORDER BY revenue_xof DESC
      LIMIT 10
    `),
  ])

  if (format === 'csv') {
    const ledgerRes = await db.execute<{
      order_number: string
      placed_at: Date
      status: string
      payment_status: string
      payment_method: string
      is_for_someone_else: boolean
      delivery_zone_name: string
      subtotal_xof: number
      discount_xof: number
      shipping_fee_xof: number
      tax_included_xof: number
      total_xof: number
      doc_numbers: string | null
    }>(sql`
      SELECT
        o.order_number,
        o.placed_at,
        o.status,
        o.payment_status,
        o.payment_method,
        o.is_for_someone_else,
        o.delivery_zone_name,
        o.subtotal_xof,
        o.discount_xof,
        o.shipping_fee_xof,
        o.tax_included_xof,
        o.total_xof,
        (
          SELECT string_agg(cd.number, ' | ' ORDER BY cd.issued_at ASC)
            FROM commerce.commercial_documents cd
           WHERE cd.order_id = o.id
             AND cd.number IS NOT NULL
        ) AS doc_numbers
      FROM commerce.orders o
      WHERE o.placed_at >= ${sinceDate}
      ORDER BY o.placed_at DESC
      LIMIT 5000
    `)

    const header = [
      'order_number',
      'placed_at',
      'status',
      'payment_status',
      'payment_method',
      'diaspora_gift',
      'delivery_zone',
      'subtotal_xof',
      'discount_xof',
      'shipping_fee_xof',
      'tax_included_xof',
      'total_xof',
      'commercial_documents',
    ].join(';')

    const rows = ledgerRes.rows.map((r) =>
      [
        csvCell(r.order_number),
        csvCell(r.placed_at instanceof Date ? r.placed_at.toISOString() : String(r.placed_at)),
        csvCell(r.status),
        csvCell(r.payment_status),
        csvCell(r.payment_method),
        csvCell(r.is_for_someone_else ? 'oui' : 'non'),
        csvCell(r.delivery_zone_name),
        csvCell(r.subtotal_xof),
        csvCell(r.discount_xof),
        csvCell(r.shipping_fee_xof),
        csvCell(r.tax_included_xof),
        csvCell(r.total_xof),
        csvCell(r.doc_numbers ?? ''),
      ].join(';'),
    )

    const csv = `\uFEFF${[header, ...rows].join('\n')}\n`
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="namplee-ventes-${daysParam}j.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  const kpi = kpiRes.rows[0] ?? {
    total_orders: 0,
    confirmed_orders: 0,
    delivered_orders: 0,
    cancelled_orders: 0,
    expired_cancelled: 0,
    delivered_gross_xof: 0,
    discounts_xof: 0,
    tax_included_xof: 0,
  }
  const cash = netCashRes.rows[0] ?? { paid_in_xof: 0, refunded_out_xof: 0 }
  const netCollectedXof = Math.max(0, cash.paid_in_xof - cash.refunded_out_xof)
  const averageOrderValueXof =
    kpi.delivered_orders > 0 ? Math.round(kpi.delivered_gross_xof / kpi.delivered_orders) : 0
  const confirmationRatePct =
    kpi.total_orders > 0 ? Math.round((kpi.confirmed_orders / kpi.total_orders) * 100) : 0

  const diasporaRow = diasporaRes.rows.find((r) => r.is_for_someone_else) ?? {
    orders_count: 0,
    revenue_xof: 0,
  }
  const localRow = diasporaRes.rows.find((r) => !r.is_for_someone_else) ?? {
    orders_count: 0,
    revenue_xof: 0,
  }

  return NextResponse.json(
    {
      period: daysParam,
      kpis: {
        totalOrders: kpi.total_orders,
        confirmedOrders: kpi.confirmed_orders,
        deliveredOrders: kpi.delivered_orders,
        cancelledOrders: kpi.cancelled_orders,
        expiredCancelledOrders: kpi.expired_cancelled,
        confirmationRatePct,
        netCollectedXof,
        netCollectedFormatted: Money.of(netCollectedXof).format(),
        paidInXof: cash.paid_in_xof,
        refundedOutXof: cash.refunded_out_xof,
        deliveredGrossXof: kpi.delivered_gross_xof,
        averageOrderValueXof,
        averageOrderValueFormatted: Money.of(averageOrderValueXof).format(),
        discountsXof: kpi.discounts_xof,
        discountsFormatted: Money.of(kpi.discounts_xof).format(),
        taxIncludedXof: kpi.tax_included_xof,
        taxIncludedFormatted: Money.of(kpi.tax_included_xof).format(),
      },
      channelSplit: {
        local: {
          ordersCount: localRow.orders_count,
          revenueXof: localRow.revenue_xof,
          revenueFormatted: Money.of(localRow.revenue_xof).format(),
        },
        diasporaGift: {
          ordersCount: diasporaRow.orders_count,
          revenueXof: diasporaRow.revenue_xof,
          revenueFormatted: Money.of(diasporaRow.revenue_xof).format(),
        },
      },
      byZone: zonesRes.rows.map((r) => ({
        zoneName: r.zone_name,
        ordersCount: r.orders_count,
        revenueXof: r.revenue_xof,
        revenueFormatted: Money.of(r.revenue_xof).format(),
      })),
      byPaymentMethod: methodsRes.rows.map((r) => ({
        paymentMethod: r.payment_method,
        ordersCount: r.orders_count,
        revenueXof: r.revenue_xof,
        revenueFormatted: Money.of(r.revenue_xof).format(),
      })),
      topVariants: topVariantsRes.rows.map((r) => ({
        sku: r.sku,
        productName: r.product_name,
        formatLabel: r.format_label,
        unitsSold: r.units_sold,
        revenueXof: r.revenue_xof,
        revenueFormatted: Money.of(r.revenue_xof).format(),
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
