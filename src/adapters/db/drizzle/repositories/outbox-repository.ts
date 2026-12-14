import { and, eq, sql } from 'drizzle-orm'
import type {
  ClaimedOutboxEvent,
  OutboxRepository,
  WaitingBackInStockSubscriber,
} from '@/modules/notifications'
import { uuidv7, type Locale } from '@/modules/shared'
import type { CommerceDb } from '../client'
import { backInStockRequests, notifications, outboxEvents } from '../schema'

export class DrizzleOutboxRepository implements OutboxRepository {
  constructor(private readonly db: CommerceDb) {}

  public async claimPendingEvents(limit: number, now: Date): Promise<ClaimedOutboxEvent[]> {
    const lockUntil = new Date(now.getTime() + 5 * 60 * 1000)

    const res = await this.db.execute<{
      id: string
      event_type: string
      aggregate_type: string
      aggregate_id: string
      payload: Record<string, unknown>
      attempts: number
    }>(sql`
      WITH cte AS (
        SELECT id
          FROM commerce.outbox_events
         WHERE (status = 'pending' AND next_attempt_at <= ${now})
            OR (status = 'processing' AND locked_until <= ${now})
         ORDER BY created_at ASC
         FOR UPDATE SKIP LOCKED
         LIMIT ${limit}
      )
      UPDATE commerce.outbox_events o
         SET status = 'processing',
             locked_until = ${lockUntil}
        FROM cte
       WHERE o.id = cte.id
      RETURNING o.id, o.event_type, o.aggregate_type, o.aggregate_id, o.payload, o.attempts
    `)

    return res.rows.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      payload: r.payload,
      attempts: r.attempts,
    }))
  }

  public async markDone(eventId: string, now: Date): Promise<void> {
    await this.db
      .update(outboxEvents)
      .set({
        status: 'done',
        lockedUntil: null,
        processedAt: now,
      })
      .where(eq(outboxEvents.id, eventId))
  }

  public async markRetryOrDead(
    eventId: string,
    attempts: number,
    nextAttemptAt: Date | null,
    isDead: boolean,
    errorMessage: string,
  ): Promise<void> {
    await this.db
      .update(outboxEvents)
      .set({
        status: isDead ? 'dead' : 'pending',
        attempts,
        nextAttemptAt: nextAttemptAt ?? new Date(),
        lockedUntil: null,
        lastError: errorMessage.slice(0, 1000),
      })
      .where(eq(outboxEvents.id, eventId))
  }

  public async recordNotification(input: {
    readonly channel: 'email' | 'whatsapp' | 'sms'
    readonly templateKey: string
    readonly locale: Locale
    readonly recipient: string
    readonly orderId: string | null
    readonly status: 'queued' | 'sent' | 'failed' | 'skipped'
    readonly provider: string
    readonly providerMessageId?: string | null
    readonly error?: string | null
    readonly sentAt?: Date | null
  }): Promise<void> {
    await this.db.insert(notifications).values({
      id: uuidv7(),
      channel: input.channel,
      templateKey: input.templateKey,
      locale: input.locale,
      recipient: input.recipient,
      orderId: input.orderId,
      status: input.status,
      provider: input.provider,
      providerMessageId: input.providerMessageId ?? null,
      error: input.error ?? null,
      sentAt: input.sentAt ?? null,
    })
  }

  public async listWaitingEmailBackInStock(
    variantId: string,
  ): Promise<WaitingBackInStockSubscriber[]> {
    const rows = await this.db
      .select({
        id: backInStockRequests.id,
        contact: backInStockRequests.contact,
        locale: backInStockRequests.locale,
      })
      .from(backInStockRequests)
      .where(
        and(
          eq(backInStockRequests.variantId, variantId),
          eq(backInStockRequests.channel, 'email'),
          eq(backInStockRequests.status, 'waiting'),
        ),
      )

    return rows.map((r) => ({
      id: r.id,
      contact: r.contact,
      locale: (r.locale === 'wo' ? 'wo' : 'fr') as Locale,
    }))
  }

  public async markBackInStockNotified(requestId: string, now: Date): Promise<void> {
    await this.db
      .update(backInStockRequests)
      .set({ status: 'notified', notifiedAt: now })
      .where(eq(backInStockRequests.id, requestId))
  }
}
