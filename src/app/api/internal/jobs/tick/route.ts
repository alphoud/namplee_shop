import { timingSafeEqual } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { NextResponse, type NextRequest } from 'next/server'
import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { scheduledJobRuns } from '@/adapters/db/drizzle/schema'
import { getContainer } from '@/config/container'
import { createRequestLogger } from '@/config/logger'
import { domainError, uuidv7 } from '@/modules/shared'
import { jsonError } from '../../../_lib/http'

export const dynamic = 'force-dynamic'

function verifyBearerSecret(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false
  const token = authHeader.slice('Bearer '.length).trim()
  const a = Buffer.from(token, 'utf8')
  const b = Buffer.from(expectedSecret, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * POST /api/internal/jobs/tick (§4.6 & §16.5) :
 * Déclenché chaque minute par Cloud Scheduler / Cloudflare Cron.
 * Exécute processOutboxBatch, expireUnconfirmedOrders, purgeExpiredSessions,
 * réconciliation d'inventaire et alertes proactives propriétaire (§16.5).
 */
export async function POST(request: NextRequest) {
  const container = getContainer()
  const reqLog = createRequestLogger('jobs.tick', request.headers.get('x-request-id') ?? uuidv7())

  const authorized = verifyBearerSecret(
    request.headers.get('authorization'),
    container.env.JOBS_TICK_SECRET,
  )
  if (!authorized) {
    return jsonError(domainError('FORBIDDEN', 'Accès non autorisé.'))
  }

  const db = getCommerceDb()
  const runId = uuidv7()
  const startedAt = container.clock.now()
  const todayIso = startedAt.toISOString().slice(0, 10)

  await db.insert(scheduledJobRuns).values({
    id: runId,
    jobName: 'tick',
    startedAt,
    status: 'running',
  })

  try {
    const [expired, outbox, purgedChatSessions, discrepancies, deadRes, aiUsageRes] =
      await Promise.all([
        container.orderConfirmationService.expireUnconfirmedOrders(),
        container.outboxProcessor.processBatch(20),
        container.assistantService.purgeExpiredSessions(),
        container.inventoryService.reconcile(),
        db.execute<{ count: number }>(sql`
          SELECT COUNT(*)::int AS count
            FROM commerce.outbox_events
           WHERE status = 'dead'
        `),
        db.execute<{ total_tokens: number }>(sql`
          SELECT COALESCE(tokens_in + tokens_out, 0)::int AS total_tokens
            FROM commerce.assistant_usage_daily
           WHERE day = ${todayIso}
           LIMIT 1
        `),
      ])

    const deadOutboxCount = deadRes.rows[0]?.count ?? 0
    const aiTokensUsedToday = aiUsageRes.rows[0]?.total_tokens ?? 0

    let ownerEmail: string | null = null
    let aiBudget = 500_000
    try {
      const payload = await container.getPayloadClient()
      const shop = (await payload.findGlobal({
        slug: 'shop_settings',
        overrideAccess: true,
      })) as { contact_email?: string | null; ai_daily_token_budget?: number | null }
      ownerEmail = shop.contact_email ?? null
      if (typeof shop.ai_daily_token_budget === 'number' && shop.ai_daily_token_budget > 0) {
        aiBudget = shop.ai_daily_token_budget
      }
    } catch {
      // Ne bloque pas le tick si le global CMS n'est pas joignable
    }

    const aiBudgetReached = aiBudget > 0 && aiTokensUsedToday >= Math.floor(aiBudget * 0.9)
    const alertReasons: string[] = []
    if (deadOutboxCount > 0) {
      alertReasons.push(`${deadOutboxCount} événement(s) outbox en statut dead`)
    }
    if (discrepancies.length > 0) {
      alertReasons.push(`${discrepancies.length} écart(s) de réconciliation d'inventaire`)
    }
    if (aiBudgetReached) {
      alertReasons.push(`Budget IA quotidien atteint (${aiTokensUsedToday}/${aiBudget} jetons)`)
    }

    let alertSent = false
    if (alertReasons.length > 0) {
      reqLog.warn(
        { deadOutboxCount, discrepanciesCount: discrepancies.length, aiTokensUsedToday, aiBudget },
        'Anomalies opérationnelles détectées lors du tick (§16.5)',
      )
      if (ownerEmail) {
        const allowAlert = await container.rateLimiter.consume('ops:alert:owner', 1, 43_200)
        if (allowAlert.allowed) {
          await container.emailChannel
            .send({
              templateKey: 'ops.alert',
              locale: 'fr',
              to: ownerEmail,
              subject: "[Namp'lee] Alerte opérationnelle — action requise",
              body: `Bonjour,\n\nDes anomalies opérationnelles ont été détectées sur la boutique Namp'lee :\n- ${alertReasons.join('\n- ')}\n\nConsultez /admin/atelier et /api/health.\n`,
              variables: {},
            })
            .then(() => {
              alertSent = true
            })
            .catch((err) => {
              reqLog.error({ err }, "Échec d'envoi de l'alerte email propriétaire")
            })
        }
      }
    }

    const details = {
      expired,
      outbox,
      purgedChatSessions,
      reconciliationDiscrepancies: discrepancies.length,
      deadOutboxCount,
      aiTokensUsedToday,
      aiBudgetReached,
      alertSent,
    }

    await db
      .update(scheduledJobRuns)
      .set({
        finishedAt: container.clock.now(),
        status: 'ok',
        details,
      })
      .where(eq(scheduledJobRuns.id, runId))

    reqLog.info(details, 'Tick terminé')

    return NextResponse.json(
      { status: 'ok', ...details },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    reqLog.error({ err: error }, "Échec lors de l'exécution du tick")
    await db
      .update(scheduledJobRuns)
      .set({
        finishedAt: container.clock.now(),
        status: 'error',
        details: { message: error instanceof Error ? error.message : String(error) },
      })
      .where(eq(scheduledJobRuns.id, runId))

    return jsonError(domainError('INTERNAL', "Erreur lors de l'exécution du tick."))
  }
}
