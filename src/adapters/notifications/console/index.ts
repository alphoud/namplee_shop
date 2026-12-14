import pino from 'pino'
import type { NotificationChannel, NotificationMessage } from '@/modules/notifications'
import { maskEmail, maskPhone } from '@/modules/shared'

const logger = pino({ name: 'notifications:console' })

export class ConsoleNotificationChannel implements NotificationChannel {
  public readonly providerName = 'console'

  constructor(public readonly channel: 'email' | 'whatsapp' | 'sms' = 'email') {}

  public async send(message: NotificationMessage): Promise<{ readonly providerMessageId?: string }> {
    const maskedRecipient = message.to.includes('@')
      ? maskEmail(message.to)
      : maskPhone(message.to)

    logger.info(
      {
        channel: this.channel,
        templateKey: message.templateKey,
        locale: message.locale,
        recipient: maskedRecipient,
        subject: message.subject,
      },
      'Notification envoyée (adaptateur console)',
    )

    return { providerMessageId: `console-${Date.now()}` }
  }
}
