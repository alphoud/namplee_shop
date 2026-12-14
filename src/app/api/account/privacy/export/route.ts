import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { domainError } from '@/modules/shared'
import { jsonError } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const container = getContainer()
  const session = await container.customerAuth.getSession(request.headers)
  if (!session) {
    return jsonError(domainError('UNAUTHORIZED', 'Veuillez vous connecter.'))
  }

  const result = await container.customerAccountService.exportPersonalData(session)
  if (!result.ok) return jsonError(result.error)

  const filename = `namplee-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`
  return new NextResponse(JSON.stringify(result.value, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
