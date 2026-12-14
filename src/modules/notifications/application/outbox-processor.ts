import type { Clock, Locale } from '@/modules/shared'
import {
  DEFAULT_TEMPLATES_FR,
  getDefaultTemplate,
  renderMessageTemplate,
} from '../domain/template-renderer'
import type { NotificationChannel } from '../ports/notification-channel'
import type { ClaimedOutboxEvent, OutboxRepository } from '../ports/outbox-repository'

// Backoff exponentiel normatif §4.6 : 1 min, 5 min, 30 min, 2 h, 12 h ; mort à la 6e tentative
export const OUTBOX_BACKOFF_SECONDS = [60, 300, 1800, 7200, 43200] as const
export const OUTBOX_MAX_ATTEMPTS = 6

export interface OutboxProcessorConfig {
  readonly shopWhatsappDisplay: string
  readonly appBaseUrl: string
  readonly onDeadLetter?: (event: ClaimedOutboxEvent, error: string) => Promise<void>
}

export interface OutboxBatchSummary {
  readonly claimed: number
  readonly processed: number
  readonly failed: number
  readonly deadLettered: number
}

function firstName(fullName: unknown): string {
  if (typeof fullName !== 'string' || !fullName.trim()) return ''
  return fullName.trim().split(/\s+/)[0] ?? ''
}

export class OutboxProcessor {
  constructor(
    private readonly repo: OutboxRepository,
    private readonly emailChannel: NotificationChannel,
    private readonly clock: Clock,
    private readonly config: OutboxProcessorConfig,
    private readonly whatsappChannel?: NotificationChannel | null,
  ) {}

  public async processBatch(limit = 20): Promise<OutboxBatchSummary> {
    const now = this.clock.now()
    const events = await this.repo.claimPendingEvents(limit, now)

    let processed = 0
    let failed = 0
    let deadLettered = 0

    for (const event of events) {
      try {
        await this.handleEvent(event, now)
        await this.repo.markDone(event.id, this.clock.now())
        processed += 1
      } catch (error) {
        failed += 1
        const nextAttempts = event.attempts + 1
        const isDead = nextAttempts >= OUTBOX_MAX_ATTEMPTS
        const delaySec =
          OUTBOX_BACKOFF_SECONDS[Math.min(nextAttempts - 1, OUTBOX_BACKOFF_SECONDS.length - 1)] ??
          43200
        const nextAttemptAt = isDead
          ? null
          : new Date(this.clock.now().getTime() + delaySec * 1000)
        const errorMessage = error instanceof Error ? error.message : String(error)

        await this.repo.markRetryOrDead(event.id, nextAttempts, nextAttemptAt, isDead, errorMessage)
        if (isDead) {
          deadLettered += 1
          if (this.config.onDeadLetter) {
            await this.config.onDeadLetter(event, errorMessage).catch(() => undefined)
          }
        }
      }
    }

    return {
      claimed: events.length,
      processed,
      failed,
      deadLettered,
    }
  }

  private async handleEvent(event: ClaimedOutboxEvent, now: Date): Promise<void> {
    const p = event.payload
    const locale: Locale = p.locale === 'wo' ? 'wo' : 'fr'

    switch (event.eventType) {
      case 'order.placed': {
        await this.sendOrderEmail('order.received', locale, p, {
          buyer_first_name: firstName(p.buyerName),
          order_number: String(p.orderNumber ?? ''),
          total: String(p.totalFormatted ?? ''),
          confirm_url: String(p.confirmUrl ?? ''),
          code: String(p.code ?? ''),
          shop_whatsapp: this.config.shopWhatsappDisplay,
        })
        return
      }
      case 'order.confirmed': {
        await this.sendOrderEmail('order.confirmed', locale, p, {
          buyer_first_name: firstName(p.buyerName),
          order_number: String(p.orderNumber ?? ''),
        })
        return
      }
      case 'order.out_for_delivery': {
        await this.sendOrderEmail('order.out_for_delivery', locale, p, {
          buyer_first_name: firstName(p.buyerName),
          order_number: String(p.orderNumber ?? ''),
          courier_first_name: firstName(p.courierName) || 'notre livreur',
          courier_phone: String(p.courierPhone ?? ''),
          tracking_url: String(p.trackingUrl ?? ''),
        })
        return
      }
      case 'order.delivered': {
        await this.sendOrderEmail('order.delivered', locale, p, {
          buyer_first_name: firstName(p.buyerName),
          order_number: String(p.orderNumber ?? ''),
        })
        return
      }
      case 'order.cancelled': {
        await this.sendOrderEmail('order.cancelled', locale, p, {
          buyer_first_name: firstName(p.buyerName),
          order_number: String(p.orderNumber ?? ''),
          shop_whatsapp: this.config.shopWhatsappDisplay,
        })
        return
      }
      case 'stock.replenished': {
        const variantId = String(p.variantId ?? event.aggregateId)
        const subscribers = await this.repo.listWaitingEmailBackInStock(variantId)
        for (const sub of subscribers) {
          const tpl = getDefaultTemplate('back_in_stock', sub.locale) ?? DEFAULT_TEMPLATES_FR['back_in_stock']!
          const vars = {
            product_name: String(p.productName ?? 'Votre produit favori'),
            product_url: `${this.config.appBaseUrl.replace(/\/+$/, '')}/boutique`,
          }
          const subject = renderMessageTemplate(tpl.subject, vars)
          const body = renderMessageTemplate(tpl.body, vars)
          const sent = await this.emailChannel.send({
            templateKey: 'back_in_stock',
            locale: sub.locale,
            to: sub.contact,
            subject,
            body,
            variables: vars,
          })
          await this.repo.recordNotification({
            channel: 'email',
            templateKey: 'back_in_stock',
            locale: sub.locale,
            recipient: sub.contact,
            orderId: null,
            status: 'sent',
            provider: this.emailChannel.providerName,
            providerMessageId: sent.providerMessageId ?? null,
            sentAt: now,
          })
          await this.repo.markBackInStockNotified(sub.id, now)
        }
        return
      }
      default:
        // Événements internes (ex. stock.availability_changed, payment.recorded) traités sans email
        return
    }
  }

  private async sendOrderEmail(
    templateKey: keyof typeof DEFAULT_TEMPLATES_FR,
    locale: Locale,
    payload: Record<string, unknown>,
    variables: Record<string, string>,
  ): Promise<void> {
    const email = typeof payload.buyerEmail === 'string' ? payload.buyerEmail.trim() : ''
    const buyerPhone =
      typeof payload.buyerPhoneE164 === 'string' ? payload.buyerPhoneE164.trim() : ''
    const buyerWhatsappOptIn = payload.buyerWhatsapp !== false
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : null

    const tpl = getDefaultTemplate(templateKey, locale) ?? DEFAULT_TEMPLATES_FR[templateKey]!
    const subject = renderMessageTemplate(tpl.subject, variables)
    const body = renderMessageTemplate(tpl.body, variables)

    if (email) {
      try {
        const sent = await this.emailChannel.send({
          templateKey,
          locale,
          to: email,
          subject,
          body,
          variables,
        })

        await this.repo.recordNotification({
          channel: 'email',
          templateKey,
          locale,
          recipient: email,
          orderId,
          status: 'sent',
          provider: this.emailChannel.providerName,
          providerMessageId: sent.providerMessageId ?? null,
          sentAt: this.clock.now(),
        })
      } catch (error) {
        await this.repo.recordNotification({
          channel: 'email',
          templateKey,
          locale,
          recipient: email,
          orderId,
          status: 'failed',
          provider: this.emailChannel.providerName,
          error: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    }

    // Phase 4 : envoi WhatsApp Cloud API si activé et opt-in acheteur présent
    if (this.whatsappChannel && buyerPhone && buyerWhatsappOptIn) {
      try {
        const sentWa = await this.whatsappChannel.send({
          templateKey,
          locale,
          to: buyerPhone,
          subject,
          body,
          variables,
        })
        await this.repo.recordNotification({
          channel: 'whatsapp',
          templateKey,
          locale,
          recipient: buyerPhone,
          orderId,
          status: 'sent',
          provider: this.whatsappChannel.providerName,
          providerMessageId: sentWa.providerMessageId ?? null,
          sentAt: this.clock.now(),
        })
      } catch (error) {
        await this.repo.recordNotification({
          channel: 'whatsapp',
          templateKey,
          locale,
          recipient: buyerPhone,
          orderId,
          status: 'failed',
          provider: this.whatsappChannel.providerName,
          error: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    }
  }
}
