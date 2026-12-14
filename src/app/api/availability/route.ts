import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { domainError, isUuid } from '@/modules/shared'
import { jsonError } from '../_lib/http'

export const dynamic = 'force-dynamic'

/**
 * Îlot de disponibilité temps réel (§3.4 & BR-STK-03) :
 * - Jamais mis en cache (Cache-Control: no-store)
 * - N'expose le chiffre exact `available` que lorsque le statut est `low_stock`.
 */
export async function GET(request: NextRequest) {
  const rawVariants = request.nextUrl.searchParams.get('variants') ?? ''
  const ids = rawVariants
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  if (ids.length === 0) {
    return NextResponse.json(
      { variants: {} },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  if (ids.length > 50 || ids.some((id) => !isUuid(id))) {
    return jsonError(domainError('VALIDATION_ERROR', 'Liste de variantes invalide.'))
  }

  const container = getContainer()
  const availability = await container.inventoryService.getAvailability(ids)

  const variants: Record<string, { status: string; available?: number }> = {}
  for (const id of ids) {
    const info = availability.get(id)
    const status = info?.status ?? 'out_of_stock'
    variants[id] =
      status === 'low_stock' && info
        ? { status, available: info.available }
        : { status }
  }

  return NextResponse.json(
    { variants },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
