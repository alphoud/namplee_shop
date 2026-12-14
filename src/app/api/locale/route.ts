import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getEnv } from '@/config/env'
import { domainError } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../_lib/http'

export const dynamic = 'force-dynamic'

const localeSchema = z.object({
  locale: z.enum(['fr', 'wo']),
})

export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = localeSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(domainError('VALIDATION_ERROR', 'Langue invalide.'))
  }

  const env = getEnv()
  const effectiveLocale = env.WOLOF_ENABLED && parsed.data.locale === 'wo' ? 'wo' : 'fr'

  const response = NextResponse.json(
    { locale: effectiveLocale },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  )

  response.cookies.set('namplee_locale', effectiveLocale, {
    httpOnly: false,
    secure: env.APP_ENV !== 'local',
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
  })

  return response
}
