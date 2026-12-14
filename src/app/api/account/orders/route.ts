import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError } from '../../_lib/http'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)
  if (!session) {
    return jsonError(domainError('UNAUTHORIZED', 'Veuillez vous connecter.'))
  }

  const orders = await container.customerAccountService.listOrders(session)
  return NextResponse.json(
    { orders },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
