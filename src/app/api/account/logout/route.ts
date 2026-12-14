import { NextResponse, type NextRequest } from 'next/server'
import { getContainer } from '@/config/container'
import { appendSetCookieHeaders, jsonError, verifyMutationOrigin } from '../../_lib/http'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const container = getContainer()
  const result = await container.customerAccountService.logout(request.headers)
  if (!result.ok) {
    return jsonError(result.error)
  }

  const response = NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
  appendSetCookieHeaders(response, result.value.setCookieHeaders)
  return response
}
