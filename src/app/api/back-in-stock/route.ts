import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { backInStockRequests, consentRecords } from '@/adapters/db/drizzle/schema'
import { getContainer } from '@/config/container'
import { hashIp, sha256Hex } from '@/modules/orders'
import { domainError, isUuid, parseBuyerPhone, uuidv7 } from '@/modules/shared'
import { jsonError, verifyMutationOrigin } from '../_lib/http'

export const dynamic = 'force-dynamic'

const backInStockSchema = z.object({
  variantId: z.string().refine(isUuid, 'Identifiant variante invalide'),
  channel: z.enum(['email', 'whatsapp']),
  contact: z.string().trim().min(5).max(160),
  consentGranted: z.literal(true),
})

/**
 * POST /api/back-in-stock (§9.4, §12.4 : 5/h/IP)
 */
export async function POST(request: NextRequest) {
  const csrfError = verifyMutationOrigin(request)
  if (csrfError) return jsonError(csrfError)

  const container = getContainer()
  const ip =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    '127.0.0.1'
  const ipHashed = hashIp(ip, container.env.IP_HASH_SALT)

  const rate = await container.rateLimiter.consume(`bis:ip:${ipHashed}`, 5, 3600)
  if (!rate.allowed) {
    return jsonError(
      domainError('RATE_LIMITED', 'Trop de demandes. Réessayez plus tard.', {
        retryAfterSec: rate.retryAfterSec,
      }),
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError(domainError('VALIDATION_ERROR', 'Corps JSON invalide.'))
  }

  const parsed = backInStockSchema.safeParse(body)
  if (!parsed.success) {
    return jsonError(
      domainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Contact ou consentement invalide.',
      ),
    )
  }

  let normalizedContact: string
  if (parsed.data.channel === 'email') {
    const emailCheck = z.string().email().safeParse(parsed.data.contact)
    if (!emailCheck.success) {
      return jsonError(domainError('VALIDATION_ERROR', 'Adresse email invalide.'))
    }
    normalizedContact = parsed.data.contact.toLowerCase()
  } else {
    const phoneRes = parseBuyerPhone(parsed.data.contact)
    if (!phoneRes.ok) return jsonError(phoneRes.error)
    normalizedContact = phoneRes.value.e164
  }

  const db = getCommerceDb()
  const now = container.clock.now()
  const unsubscribeTokenHash = sha256Hex(randomBytes(24).toString('base64url'))

  await db
    .insert(backInStockRequests)
    .values({
      id: uuidv7(),
      variantId: parsed.data.variantId,
      channel: parsed.data.channel,
      contact: normalizedContact,
      locale: 'fr',
      consentAt: now,
      consentTextVersion: '1.0.0',
      status: 'waiting',
      unsubscribeTokenHash,
    })
    .onConflictDoNothing()

  await db.insert(consentRecords).values({
    id: uuidv7(),
    subjectType: 'contact',
    subjectRef: normalizedContact,
    purpose: 'back_in_stock',
    granted: true,
    documentVersion: '1.0.0',
    source: 'back_in_stock_form',
    ipHash: ipHashed,
  })

  return NextResponse.json(
    { subscribed: true },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  )
}
