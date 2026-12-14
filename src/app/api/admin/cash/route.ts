import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { Money } from '@/modules/shared'
import { jsonError } from '../../_lib/http'
import { requireAdminSession } from '../_lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireAdminSession(request.headers, ['owner', 'manager', 'atelier'])
  if (!auth.ok) return jsonError(auth.error)

  const shipments = await getContainer().orderOperationsService.listUnremittedCourierCash()
  const totalXof = shipments.reduce((sum, s) => sum + (s.cashCollectedXof ?? 0), 0)

  return NextResponse.json(
    {
      totalXof,
      totalFormatted: Money.of(totalXof).format(),
      shipments: shipments.map((s) => ({
        ...s,
        cashCollectedFormatted: Money.of(s.cashCollectedXof ?? 0).format(),
      })),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
