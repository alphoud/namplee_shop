import type { Locale } from '@/modules/shared'

export interface ClaimedOutboxEvent {
  readonly id: string
  readonly eventType: string
  readonly aggregateType: string
  readonly aggregateId: string
  readonly payload: Record<string, unknown>
  readonly attempts: number
}

export interface WaitingBackInStockSubscriber {
  readonly id: string
  readonly contact: string
  readonly locale: Locale
}

export interface OutboxRepository {
  claimPendingEvents(limit: number, now: Date): Promise<ClaimedOutboxEvent[]>
  markDone(eventId: string, now: Date): Promise<void>
  markRetryOrDead(
    eventId: string,
    attempts: number,
    nextAttemptAt: Date | null,
    isDead: boolean,
    errorMessage: string,
  ): Promise<void>
  recordNotification(input: {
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
  }): Promise<void>
  listWaitingEmailBackInStock(variantId: string): Promise<WaitingBackInStockSubscriber[]>
  markBackInStockNotified(requestId: string, now: Date): Promise<void>
}
