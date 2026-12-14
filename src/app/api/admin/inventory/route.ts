import { desc, eq } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import {
  backInStockRequests,
  inventoryLevels,
  stockMovements,
} from '@/adapters/db/drizzle/schema'
import { getContainer } from '@/config/container'
import { jsonError } from '../../_lib/http'
import { requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const container = getContainer()
  const payload = await container.getPayloadClient()
  const db = getCommerceDb()

  const [variantsRes, levels, movements, backInStock] = await Promise.all([
    payload.find({
      collection: 'product_variants',
      locale: 'fr',
      depth: 1,
      limit: 200,
      overrideAccess: true,
    }),
    db.select().from(inventoryLevels),
    db.select().from(stockMovements).orderBy(desc(stockMovements.createdAt)).limit(50),
    db
      .select()
      .from(backInStockRequests)
      .where(eq(backInStockRequests.status, 'waiting'))
      .orderBy(desc(backInStockRequests.createdAt))
      .limit(100),
  ])

  const levelByVariant = new Map(levels.map((l) => [l.variantId, l]))

  const items = (variantsRes.docs as unknown as Array<Record<string, unknown>>).map((v) => {
    const id = String(v.id)
    const prod =
      typeof v.product === 'object' && v.product !== null
        ? (v.product as { name?: string; slug?: string; status?: string })
        : null
    const lvl = levelByVariant.get(id)
    const onHand = lvl?.onHand ?? 0
    const reserved = lvl?.reserved ?? 0
    const available = Math.max(0, onHand - reserved)
    const threshold = lvl?.lowStockThreshold ?? 5

    return {
      variantId: id,
      sku: String(v.sku ?? ''),
      formatLabel: String(v.format_label ?? ''),
      productName: prod?.name ?? String(v.sku ?? ''),
      productSlug: prod?.slug ?? null,
      productStatus: prod?.status ?? 'draft',
      onHand,
      reserved,
      available,
      lowStockThreshold: threshold,
      status: available <= 0 ? 'out_of_stock' : available <= threshold ? 'low_stock' : 'in_stock',
    }
  })

  const variantNameById = new Map(items.map((i) => [i.variantId, `${i.productName} (${i.formatLabel})`]))
  const appBase = container.env.APP_BASE_URL.replace(/\/+$/, '')

  return NextResponse.json(
    {
      items,
      recentMovements: movements.map((m) => ({
        ...m,
        variantLabel: variantNameById.get(m.variantId) ?? m.variantId,
      })),
      waitingBackInStock: backInStock.map((req) => {
        const label = variantNameById.get(req.variantId) ?? 'votre soin'
        const digits = req.contact.replace(/\D/g, '')
        const whatsappUrl =
          req.channel === 'whatsapp' && digits
            ? `https://wa.me/${digits}?text=${encodeURIComponent(`Bonne nouvelle de Namp'lee : ${label} est de retour ! Commandez-le ici : ${appBase}/boutique`)}`
            : null
        return {
          ...req,
          variantLabel: label,
          whatsappUrl,
        }
      }),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
